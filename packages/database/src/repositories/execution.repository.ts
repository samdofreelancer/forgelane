import { transitionTask } from '@forgelane/domain';
import { and, count, desc, eq, inArray } from 'drizzle-orm';
import type { Database } from '../client';
import { agentSessions, executions, projects, tasks } from '../schema';

export type ExecutionRecord = typeof executions.$inferSelect;
export type AgentSessionRecord = typeof agentSessions.$inferSelect;

export interface CreateStartingExecutionInput {
  id: string;
  taskId: string;
  provider: string;
}

export interface AttachSessionAndStartInput {
  taskId: string;
  executionId: string;
  provider: string;
  providerSessionId: string;
  title: string;
}

export class ExecutionRepository {
  constructor(private readonly db: Database) {}

  async createStarting(
    input: CreateStartingExecutionInput,
  ): Promise<{ created: boolean; execution: ExecutionRecord }> {
    const [inserted] = await this.db
      .insert(executions)
      .values(input)
      .onConflictDoNothing()
      .returning();
    if (inserted) return { created: true, execution: inserted };

    const active = await this.getActiveByTask(input.taskId);
    if (active) return { created: false, execution: active };
    throw new Error('Execution could not be created or reconciled');
  }

  async getById(id: string): Promise<ExecutionRecord | null> {
    const [execution] = await this.db
      .select()
      .from(executions)
      .where(eq(executions.id, id))
      .limit(1);
    return execution ?? null;
  }

  async getActiveByTask(taskId: string): Promise<ExecutionRecord | null> {
    const [execution] = await this.db
      .select()
      .from(executions)
      .where(
        and(eq(executions.taskId, taskId), inArray(executions.status, ['starting', 'running'])),
      )
      .orderBy(desc(executions.startedAt), desc(executions.id))
      .limit(1);
    return execution ?? null;
  }

  async listActiveSessions() {
    return this.db
      .select({
        sessionId: agentSessions.id,
        executionId: executions.id,
        provider: agentSessions.provider,
        providerSessionId: agentSessions.providerSessionId,
        title: agentSessions.title,
        workspaceId: projects.workspaceId,
      })
      .from(agentSessions)
      .innerJoin(executions, eq(agentSessions.executionId, executions.id))
      .innerJoin(tasks, eq(executions.taskId, tasks.id))
      .innerJoin(projects, eq(tasks.projectId, projects.id))
      .where(inArray(executions.status, ['starting', 'running']));
  }

  async countActive() {
    const [result] = await this.db
      .select({ count: count() })
      .from(executions)
      .where(inArray(executions.status, ['starting', 'running']));
    return result?.count ?? 0;
  }

  async attachSessionAndStart(input: AttachSessionAndStartInput): Promise<{
    execution: ExecutionRecord;
    session: AgentSessionRecord;
    task: typeof tasks.$inferSelect;
  }> {
    return this.db.transaction(async (tx) => {
      const [task] = await tx
        .select()
        .from(tasks)
        .where(eq(tasks.id, input.taskId))
        .for('update')
        .limit(1);
      if (!task) throw new Error('Task not found');
      const [execution] = await tx
        .select()
        .from(executions)
        .where(eq(executions.id, input.executionId))
        .for('update')
        .limit(1);
      if (!execution) throw new Error('Execution not found');
      if (execution.status !== 'starting') throw new Error('Execution is not starting');

      const now = new Date();
      const domainTask = { ...task, labels: [], dueDate: task.dueDate ?? null };
      const transition =
        task.status === 'open'
          ? transitionTask(domainTask, { type: 'start_execution', executionId: execution.id }, now)
          : task.status === 'review'
            ? transitionTask(
                domainTask,
                { type: 'request_changes', executionId: execution.id },
                now,
              )
            : null;
      if (!transition) throw new Error('Task is not eligible for a new execution');
      if (!transition.ok) throw new Error(transition.error.message);

      const [existingSession] = await tx
        .select()
        .from(agentSessions)
        .where(
          and(
            eq(agentSessions.provider, input.provider),
            eq(agentSessions.providerSessionId, input.providerSessionId),
          ),
        )
        .for('update')
        .limit(1);
      const [session] = existingSession
        ? await tx
            .update(agentSessions)
            .set({ executionId: execution.id, title: input.title, updatedAt: now })
            .where(eq(agentSessions.id, existingSession.id))
            .returning()
        : await tx
            .insert(agentSessions)
            .values({
              executionId: execution.id,
              provider: input.provider,
              providerSessionId: input.providerSessionId,
              title: input.title,
            })
            .returning();
      if (!session) throw new Error('Session attach returned no row');

      const [updatedExecution] = await tx
        .update(executions)
        .set({ status: 'running', startedAt: now })
        .where(eq(executions.id, execution.id))
        .returning();
      if (!updatedExecution) throw new Error('Execution update returned no row');

      const [updatedTask] = await tx
        .update(tasks)
        .set({
          status: transition.value.status,
          currentExecutionId: transition.value.currentExecutionId,
          updatedAt: now,
        })
        .where(eq(tasks.id, task.id))
        .returning();
      if (!updatedTask) throw new Error('Task update returned no row');

      return { execution: updatedExecution, session, task: updatedTask };
    });
  }

  async finish(
    executionId: string,
    outcome: 'completed' | 'failed' | 'stopped',
  ): Promise<{ execution: ExecutionRecord; task: typeof tasks.$inferSelect | null }> {
    return this.db.transaction(async (tx) => {
      const [execution] = await tx
        .select()
        .from(executions)
        .where(eq(executions.id, executionId))
        .for('update')
        .limit(1);
      if (!execution) throw new Error('Execution not found');

      const [task] = await tx
        .select()
        .from(tasks)
        .where(eq(tasks.id, execution.taskId))
        .for('update')
        .limit(1);
      if (execution.status !== 'starting' && execution.status !== 'running') {
        return { execution, task: task ?? null };
      }

      const now = new Date();
      let updatedTask = task ?? null;
      if (task?.status === 'in_progress' && task.currentExecutionId === execution.id) {
        const transition = transitionTask(
          { ...task, labels: [], dueDate: task.dueDate ?? null },
          { type: outcome === 'completed' ? 'agent_completed' : 'agent_stopped' },
          now,
        );
        if (!transition.ok) throw new Error(transition.error.message);
        const [savedTask] = await tx
          .update(tasks)
          .set({
            status: transition.value.status,
            currentExecutionId: transition.value.currentExecutionId,
            updatedAt: now,
          })
          .where(eq(tasks.id, task.id))
          .returning();
        if (!savedTask) throw new Error('Task update returned no row');
        updatedTask = savedTask;
      }

      const [updatedExecution] = await tx
        .update(executions)
        .set({ status: outcome, finishedAt: now })
        .where(eq(executions.id, execution.id))
        .returning();
      if (!updatedExecution) throw new Error('Execution update returned no row');

      return { execution: updatedExecution, task: updatedTask };
    });
  }

  async markFailed(executionId: string): Promise<ExecutionRecord> {
    const [updated] = await this.db
      .update(executions)
      .set({ status: 'failed', finishedAt: new Date() })
      .where(and(eq(executions.id, executionId), eq(executions.status, 'starting')))
      .returning();
    if (updated) return updated;
    const existing = await this.getById(executionId);
    if (!existing) throw new Error('Execution not found');
    return existing;
  }
}
