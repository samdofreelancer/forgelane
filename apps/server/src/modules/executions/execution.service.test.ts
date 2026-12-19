import { describe, expect, it, vi } from 'vitest';
import { ExecutionService } from './execution.service';

const task = {
  id: '22222222-2222-4222-8222-222222222222',
  projectId: '11111111-1111-4111-8111-111111111111',
  title: 'Implement feature',
  description: 'Implement the feature and test it',
  status: 'open',
  currentExecutionId: null,
  createdAt: new Date('2026-12-05T00:00:00.000Z'),
  updatedAt: new Date('2026-12-05T00:00:00.000Z'),
};
const project = {
  id: task.projectId,
  name: 'ForgeLane',
  workspaceId: 'workspace-main',
  createdAt: task.createdAt,
  updatedAt: task.updatedAt,
};
const execution = {
  id: '33333333-3333-4333-8333-333333333333',
  taskId: task.id,
  provider: 'opencode',
  status: 'starting',
  startedAt: null,
  finishedAt: null,
};
const session = {
  id: '44444444-4444-4444-8444-444444444444',
  executionId: execution.id,
  provider: 'opencode',
  providerSessionId: 'provider-session-1',
  title: task.title,
  createdAt: task.createdAt,
};

function setup() {
  const dependencies = {
    tasks: { getById: vi.fn().mockResolvedValue(task) },
    projects: { getById: vi.fn().mockResolvedValue(project) },
    executions: {
      getById: vi.fn().mockResolvedValue(execution),
      getActiveByTask: vi.fn().mockResolvedValue(null),
      createStarting: vi.fn().mockImplementation(async (input: { id: string }) => ({
        created: true,
        execution: { ...execution, id: input.id },
      })),
      attachSessionAndStart: vi.fn().mockResolvedValue({
        execution: { ...execution, status: 'running' },
        session,
        task: { ...task, status: 'in_progress', currentExecutionId: execution.id },
      }),
      markFailed: vi.fn().mockResolvedValue({ ...execution, status: 'failed' }),
      finish: vi.fn().mockResolvedValue({
        execution: { ...execution, status: 'failed' },
        task: { ...task, status: 'review' },
      }),
      countActive: vi.fn().mockResolvedValue(0),
    },
    sessions: {
      getById: vi.fn().mockResolvedValue(session),
      getByExecutionId: vi.fn().mockResolvedValue(session),
    },
    host: {
      createExecution: vi.fn().mockResolvedValue({
        executionId: execution.id,
        sessionId: session.providerSessionId,
      }),
      sendMessage: vi.fn().mockResolvedValue({ messageId: 'message-1' }),
      stopSession: vi.fn().mockResolvedValue({ stopped: true }),
      command: vi.fn().mockResolvedValue({ sessionId: session.providerSessionId }),
      listModels: vi.fn().mockResolvedValue([]),
      listWorkspaces: vi.fn().mockResolvedValue([]),
      getOpenCodeStatus: vi.fn().mockResolvedValue({
        state: 'connected',
        autoConnect: true,
        version: '2.4.5',
      }),
      connectOpenCode: vi.fn().mockResolvedValue({
        state: 'connected',
        autoConnect: false,
        version: '2.4.5',
      }),
      disconnectOpenCode: vi.fn().mockResolvedValue({
        state: 'disconnected',
        autoConnect: false,
      }),
      setOpenCodeAutoConnect: vi.fn().mockResolvedValue({
        state: 'connected',
        autoConnect: true,
        version: '2.4.5',
      }),
    },
  };
  return dependencies;
}

describe('ExecutionService', () => {
  it('creates the provider session, persists its mapping, then queues the initial prompt', async () => {
    const dependencies = setup();
    const service = new ExecutionService(dependencies, () => execution.id);

    const result = await service.startTask(task.id, {
      model: { providerId: 'openai', modelId: 'gpt-6' },
    });

    expect(dependencies.host.createExecution).toHaveBeenCalledWith({
      executionId: execution.id,
      workspaceId: 'workspace-main',
      title: task.title,
      model: { providerId: 'openai', modelId: 'gpt-6' },
    });
    expect(dependencies.executions.attachSessionAndStart).toHaveBeenCalledWith({
      taskId: task.id,
      executionId: execution.id,
      provider: 'opencode',
      providerSessionId: session.providerSessionId,
      title: task.title,
    });
    expect(dependencies.host.sendMessage).toHaveBeenCalledWith({
      workspaceId: 'workspace-main',
      sessionId: session.providerSessionId,
      text: task.description,
    });
    expect(result.session?.id).toBe(session.id);
    const attachOrder = dependencies.executions.attachSessionAndStart.mock.invocationCallOrder[0];
    const promptOrder = dependencies.host.sendMessage.mock.invocationCallOrder[0];
    expect(attachOrder).toBeDefined();
    expect(promptOrder).toBeDefined();
    expect(attachOrder).toBeLessThan(promptOrder ?? Number.MAX_SAFE_INTEGER);
  });

  it('does not create a second Host session when an execution is already active', async () => {
    const dependencies = setup();
    dependencies.executions.getActiveByTask.mockResolvedValue({ ...execution, status: 'running' });
    const service = new ExecutionService(dependencies, () => execution.id);

    const result = await service.startTask(task.id);

    expect(result.alreadyRunning).toBe(true);
    expect(dependencies.host.createExecution).not.toHaveBeenCalled();
    expect(dependencies.host.sendMessage).not.toHaveBeenCalled();
  });

  it('refuses to start when the project has no registered workspace', async () => {
    const dependencies = setup();
    dependencies.projects.getById.mockResolvedValue({ ...project, workspaceId: null });
    const service = new ExecutionService(dependencies, () => execution.id);

    await expect(service.startTask(task.id)).rejects.toMatchObject({
      status: 409,
      code: 'workspace_not_connected',
    });
    expect(dependencies.host.createExecution).not.toHaveBeenCalled();
  });

  it('keeps the task open and marks the execution failed if Host cannot create a session', async () => {
    const dependencies = setup();
    dependencies.host.createExecution.mockRejectedValue(new Error('Host unavailable'));
    const service = new ExecutionService(dependencies, () => execution.id);

    await expect(service.startTask(task.id)).rejects.toThrow('Host unavailable');
    expect(dependencies.executions.markFailed).toHaveBeenCalledWith(execution.id);
    expect(dependencies.executions.attachSessionAndStart).not.toHaveBeenCalled();
  });

  it('stops the provider session and moves the started task to review if the initial prompt fails', async () => {
    const dependencies = setup();
    dependencies.host.sendMessage.mockRejectedValue(new Error('Prompt rejected'));
    const service = new ExecutionService(dependencies, () => execution.id);

    await expect(service.startTask(task.id)).rejects.toThrow('Prompt rejected');
    expect(dependencies.host.stopSession).toHaveBeenCalledWith({
      workspaceId: 'workspace-main',
      sessionId: session.providerSessionId,
    });
    expect(dependencies.executions.finish).toHaveBeenCalledWith(execution.id, 'failed');
  });

  it('starts a new execution for Request Changes and sends the reviewer feedback as its first prompt', async () => {
    const dependencies = setup();
    dependencies.tasks.getById.mockResolvedValue({
      ...task,
      status: 'review',
      currentExecutionId: execution.id,
    });
    const service = new ExecutionService(
      dependencies,
      () => '66666666-6666-4666-8666-666666666666',
    );

    const result = await service.requestChanges(task.id, {
      feedback: 'Please add integration tests',
    });

    expect(dependencies.host.createExecution).not.toHaveBeenCalled();
    expect(dependencies.host.command).toHaveBeenCalledWith({
      type: 'resume_session',
      workspaceId: 'workspace-main',
      sessionId: session.providerSessionId,
    });
    expect(dependencies.executions.attachSessionAndStart).toHaveBeenCalledWith({
      taskId: task.id,
      executionId: '66666666-6666-4666-8666-666666666666',
      provider: 'opencode',
      providerSessionId: session.providerSessionId,
      title: task.title,
    });
    expect(dependencies.host.sendMessage).toHaveBeenCalledWith({
      workspaceId: 'workspace-main',
      sessionId: session.providerSessionId,
      text: 'Please add integration tests',
    });
    expect(result.alreadyRunning).toBe(false);
  });

  it('refuses to disconnect OpenCode while executions are active', async () => {
    const dependencies = setup();
    dependencies.executions.countActive.mockResolvedValue(2);
    const service = new ExecutionService(dependencies, () => execution.id);

    await expect(service.disconnectOpenCode()).rejects.toMatchObject({
      status: 409,
      code: 'active_executions',
    });
    expect(dependencies.host.disconnectOpenCode).not.toHaveBeenCalled();
  });

  it('disconnects and disables auto-connect when no execution is active', async () => {
    const dependencies = setup();
    const service = new ExecutionService(dependencies, () => execution.id);

    await expect(service.disconnectOpenCode()).resolves.toMatchObject({
      state: 'disconnected',
      autoConnect: false,
      activeExecutions: 0,
    });
    expect(dependencies.host.disconnectOpenCode).toHaveBeenCalledOnce();
  });

  it('includes the active execution count in successful connection responses', async () => {
    const dependencies = setup();
    dependencies.executions.countActive.mockResolvedValue(3);
    const service = new ExecutionService(dependencies, () => execution.id);

    await expect(service.connectOpenCode()).resolves.toMatchObject({
      state: 'connected',
      activeExecutions: 3,
    });
  });

  it('serializes task starts with disconnect so a new execution cannot race past the active check', async () => {
    const dependencies = setup();
    dependencies.executions.countActive.mockResolvedValue(1);
    let finishCreate!: (result: { executionId: string; sessionId: string }) => void;
    dependencies.host.createExecution.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishCreate = resolve;
        }),
    );
    const service = new ExecutionService(dependencies, () => execution.id);

    const starting = service.startTask(task.id);
    await vi.waitFor(() => expect(dependencies.host.createExecution).toHaveBeenCalledOnce());
    const disconnecting = service.disconnectOpenCode();
    finishCreate({ executionId: execution.id, sessionId: session.providerSessionId });

    await starting;
    await expect(disconnecting).rejects.toMatchObject({ code: 'active_executions' });
    expect(dependencies.host.disconnectOpenCode).not.toHaveBeenCalled();
  });
});
