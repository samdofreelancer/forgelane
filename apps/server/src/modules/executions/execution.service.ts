import { randomUUID } from 'node:crypto';
import type {
  ExecutionRepository,
  ProjectRepository,
  SessionRepository,
  TaskRepository,
} from '@forgelane/database';
import type { AgentHostClient } from '../../host/agent-host-client';

export class ExecutionServiceError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ExecutionServiceError';
  }
}

export interface StartExecutionOptions {
  model?: { providerId: string; modelId: string; variant?: string };
}

export interface ExecutionServiceDependencies {
  tasks: Pick<TaskRepository, 'getById'>;
  projects: Pick<ProjectRepository, 'getById'>;
  executions: Pick<
    ExecutionRepository,
    | 'getById'
    | 'getActiveByTask'
    | 'createStarting'
    | 'attachSessionAndStart'
    | 'markFailed'
    | 'finish'
    | 'countActive'
  >;
  sessions: Pick<SessionRepository, 'getById' | 'getByExecutionId'>;
  host: Pick<
    AgentHostClient,
    | 'createExecution'
    | 'sendMessage'
    | 'stopSession'
    | 'listModels'
    | 'listWorkspaces'
    | 'command'
    | 'getOpenCodeStatus'
    | 'connectOpenCode'
    | 'disconnectOpenCode'
    | 'setOpenCodeAutoConnect'
  >;
}

class ExecutionLifecycleLock {
  private operation: Promise<void> = Promise.resolve();

  async run<T>(callback: () => Promise<T>): Promise<T> {
    const previous = this.operation;
    let release!: () => void;
    this.operation = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await callback();
    } finally {
      release();
    }
  }
}

export class ExecutionService {
  private readonly lifecycleLock = new ExecutionLifecycleLock();

  constructor(
    private readonly dependencies: ExecutionServiceDependencies,
    private readonly createId: () => string = randomUUID,
  ) {}

  async startTask(taskId: string, options: StartExecutionOptions = {}) {
    return this.lifecycleLock.run(() => this.startTaskLocked(taskId, options));
  }

  private async startTaskLocked(taskId: string, options: StartExecutionOptions = {}) {
    const task = await this.dependencies.tasks.getById(taskId);
    if (!task) throw new ExecutionServiceError(404, 'task_not_found', 'Task not found');

    const active = await this.dependencies.executions.getActiveByTask(task.id);
    if (active) {
      return {
        execution: active,
        session: await this.dependencies.sessions.getByExecutionId(active.id),
        task,
        alreadyRunning: true,
      };
    }

    if (task.status !== 'open') {
      throw new ExecutionServiceError(
        409,
        'task_not_startable',
        'Only open tasks can start a new execution',
      );
    }

    const project = await this.dependencies.projects.getById(task.projectId);
    if (!project) throw new ExecutionServiceError(404, 'project_not_found', 'Project not found');
    if (!project.workspaceId) {
      throw new ExecutionServiceError(
        409,
        'workspace_not_connected',
        'Connect a workspace before starting this task',
      );
    }

    const created = await this.dependencies.executions.createStarting({
      id: this.createId(),
      taskId: task.id,
      provider: 'opencode',
    });
    if (!created.created) {
      return {
        execution: created.execution,
        session: await this.dependencies.sessions.getByExecutionId(created.execution.id),
        task,
        alreadyRunning: true,
      };
    }

    const model = options.model
      ? {
          providerId: options.model.providerId,
          modelId: options.model.modelId,
          ...(options.model.variant ? { variant: options.model.variant } : {}),
        }
      : undefined;

    let providerSessionId: string;
    try {
      const providerSession = await this.dependencies.host.createExecution({
        executionId: created.execution.id,
        workspaceId: project.workspaceId,
        title: task.title,
        ...(model ? { model } : {}),
      });
      providerSessionId = providerSession.sessionId;
    } catch (error) {
      await this.dependencies.executions.markFailed(created.execution.id);
      throw error;
    }

    let attached: Awaited<ReturnType<ExecutionRepository['attachSessionAndStart']>>;
    try {
      attached = await this.dependencies.executions.attachSessionAndStart({
        taskId: task.id,
        executionId: created.execution.id,
        provider: 'opencode',
        providerSessionId,
        title: task.title,
      });
    } catch (error) {
      await this.dependencies.host
        .stopSession({
          workspaceId: project.workspaceId,
          sessionId: providerSessionId,
        })
        .catch(() => undefined);
      await this.dependencies.executions.markFailed(created.execution.id);
      throw error;
    }

    try {
      await this.dependencies.host.sendMessage({
        workspaceId: project.workspaceId,
        sessionId: providerSessionId,
        text: task.description ?? task.title,
      });
    } catch (error) {
      await this.dependencies.host
        .stopSession({
          workspaceId: project.workspaceId,
          sessionId: providerSessionId,
        })
        .catch(() => undefined);
      await this.dependencies.executions.finish(created.execution.id, 'failed');
      throw error;
    }

    return { ...attached, alreadyRunning: false };
  }

  async sendMessage(
    internalSessionId: string,
    input: { text: string; model?: { providerId: string; modelId: string; variant?: string } },
  ) {
    const context = await this.getSessionContext(internalSessionId);
    return this.dependencies.host.sendMessage({
      workspaceId: context.workspaceId,
      sessionId: context.session.providerSessionId,
      text: input.text,
      ...(input.model ? { model: input.model } : {}),
    });
  }

  async requestChanges(
    taskId: string,
    input: { feedback: string; model?: { providerId: string; modelId: string; variant?: string } },
  ) {
    return this.lifecycleLock.run(() => this.requestChangesLocked(taskId, input));
  }

  private async requestChangesLocked(
    taskId: string,
    input: { feedback: string; model?: { providerId: string; modelId: string; variant?: string } },
  ) {
    const task = await this.dependencies.tasks.getById(taskId);
    if (!task) throw new ExecutionServiceError(404, 'task_not_found', 'Task not found');
    if (task.status !== 'review') {
      throw new ExecutionServiceError(
        409,
        'task_not_in_review',
        'Only tasks in Review can request changes',
      );
    }
    const project = await this.dependencies.projects.getById(task.projectId);
    if (!project) throw new ExecutionServiceError(404, 'project_not_found', 'Project not found');
    if (!project.workspaceId) {
      throw new ExecutionServiceError(
        409,
        'workspace_not_connected',
        'Connect a workspace before continuing',
      );
    }
    const previousSession = task.currentExecutionId
      ? await this.dependencies.sessions.getByExecutionId(task.currentExecutionId)
      : null;
    if (!previousSession) {
      throw new ExecutionServiceError(
        409,
        'review_session_not_found',
        'The previous agent session could not be found for this task',
      );
    }
    const created = await this.dependencies.executions.createStarting({
      id: this.createId(),
      taskId: task.id,
      provider: 'opencode',
    });
    if (!created.created) {
      return {
        execution: created.execution,
        session: await this.dependencies.sessions.getByExecutionId(created.execution.id),
        task,
        alreadyRunning: true,
      };
    }
    const model = input.model
      ? {
          providerId: input.model.providerId,
          modelId: input.model.modelId,
          ...(input.model.variant ? { variant: input.model.variant } : {}),
        }
      : undefined;
    let providerSessionId: string;
    try {
      providerSessionId = previousSession.providerSessionId;
      await this.dependencies.host.command({
        type: 'resume_session',
        workspaceId: project.workspaceId,
        sessionId: providerSessionId,
      });
    } catch (error) {
      await this.dependencies.executions.markFailed(created.execution.id);
      throw error;
    }
    let attached: Awaited<ReturnType<ExecutionRepository['attachSessionAndStart']>>;
    try {
      attached = await this.dependencies.executions.attachSessionAndStart({
        taskId: task.id,
        executionId: created.execution.id,
        provider: 'opencode',
        providerSessionId,
        title: task.title,
      });
    } catch (error) {
      await this.dependencies.executions.markFailed(created.execution.id);
      throw error;
    }
    try {
      await this.dependencies.host.sendMessage({
        workspaceId: project.workspaceId,
        sessionId: providerSessionId,
        text: input.feedback,
        ...(model ? { model } : {}),
      });
    } catch (error) {
      await this.dependencies.executions.finish(created.execution.id, 'failed');
      throw error;
    }
    return { ...attached, alreadyRunning: false };
  }

  async listModelsForTask(taskId: string) {
    const task = await this.dependencies.tasks.getById(taskId);
    if (!task) throw new ExecutionServiceError(404, 'task_not_found', 'Task not found');
    const project = await this.dependencies.projects.getById(task.projectId);
    if (!project) throw new ExecutionServiceError(404, 'project_not_found', 'Project not found');
    if (!project.workspaceId) {
      throw new ExecutionServiceError(409, 'workspace_not_connected', 'Connect a workspace first');
    }
    return this.dependencies.host.listModels(project.workspaceId);
  }

  async listWorkspaces() {
    return this.dependencies.host.listWorkspaces();
  }

  async getOpenCodeStatus() {
    const [status, activeExecutions] = await Promise.all([
      this.dependencies.host.getOpenCodeStatus(),
      this.dependencies.executions.countActive(),
    ]);
    return { ...status, activeExecutions };
  }

  async connectOpenCode() {
    const status = await this.dependencies.host.connectOpenCode();
    return { ...status, activeExecutions: await this.dependencies.executions.countActive() };
  }

  async setOpenCodeAutoConnect(enabled: boolean) {
    if (enabled) {
      const status = await this.dependencies.host.setOpenCodeAutoConnect(true);
      return { ...status, activeExecutions: await this.dependencies.executions.countActive() };
    }
    return this.disconnectOpenCode();
  }

  async disconnectOpenCode() {
    return this.lifecycleLock.run(async () => {
      const activeExecutions = await this.dependencies.executions.countActive();
      if (activeExecutions > 0) {
        throw new ExecutionServiceError(
          409,
          'active_executions',
          `Cannot disconnect OpenCode while ${activeExecutions} execution${activeExecutions === 1 ? ' is' : 's are'} starting or running.`,
        );
      }
      const status = await this.dependencies.host.disconnectOpenCode();
      return { ...status, activeExecutions: 0 };
    });
  }

  async getSessionForTask(taskId: string) {
    const task = await this.dependencies.tasks.getById(taskId);
    if (!task) throw new ExecutionServiceError(404, 'task_not_found', 'Task not found');
    if (!task.currentExecutionId) return null;
    const session = await this.dependencies.sessions.getByExecutionId(task.currentExecutionId);
    if (!session) return null;
    const execution = await this.dependencies.executions.getById(task.currentExecutionId);
    return execution ? { session: { id: session.id, title: session.title }, execution } : null;
  }

  async stopSession(internalSessionId: string) {
    const context = await this.getSessionContext(internalSessionId);
    const result = await this.dependencies.host.stopSession({
      workspaceId: context.workspaceId,
      sessionId: context.session.providerSessionId,
    });
    if (result.stopped) {
      const finished = await this.dependencies.executions.finish(context.execution.id, 'stopped');
      return { ...result, execution: finished.execution, task: finished.task };
    }
    return result;
  }

  async getSessionContext(internalSessionId: string) {
    const session = await this.dependencies.sessions.getById(internalSessionId);
    if (!session) throw new ExecutionServiceError(404, 'session_not_found', 'Session not found');
    const execution = await this.dependencies.executions.getById(session.executionId);
    if (!execution)
      throw new ExecutionServiceError(404, 'execution_not_found', 'Execution not found');
    const task = await this.dependencies.tasks.getById(execution.taskId);
    if (!task) throw new ExecutionServiceError(404, 'task_not_found', 'Task not found');
    const project = await this.dependencies.projects.getById(task.projectId);
    if (!project) throw new ExecutionServiceError(404, 'project_not_found', 'Project not found');
    if (!project.workspaceId) {
      throw new ExecutionServiceError(
        409,
        'workspace_not_connected',
        'Session workspace is no longer connected',
      );
    }
    return { session, execution, task, project, workspaceId: project.workspaceId };
  }
}
