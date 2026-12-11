import { resolve } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase } from '../../../packages/database/src/client';
import { ApprovalRepository } from '../../../packages/database/src/repositories/approval.repository';
import { EventRepository } from '../../../packages/database/src/repositories/event.repository';
import { ExecutionRepository } from '../../../packages/database/src/repositories/execution.repository';
import { ProjectRepository } from '../../../packages/database/src/repositories/project.repository';
import { SessionRepository } from '../../../packages/database/src/repositories/session.repository';
import { TaskRepository } from '../../../packages/database/src/repositories/task.repository';
import * as schema from '../../../packages/database/src/schema';

describe('PostgreSQL repositories', () => {
  let container: StartedPostgreSqlContainer | undefined;
  let database: ReturnType<typeof createDatabase>;

  beforeAll(async () => {
    const externalConnectionString = Reflect.get(process.env, 'TEST_DATABASE_URL') as
      | string
      | undefined;
    if (externalConnectionString) {
      database = createDatabase(externalConnectionString);
    } else {
      container = await new PostgreSqlContainer('postgres:16-alpine').start();
      database = createDatabase(container.getConnectionUri());
    }

    await migrate(database.db, {
      migrationsFolder: resolve(process.cwd(), 'packages/database/drizzle'),
    });
  }, 120_000);

  afterAll(async () => {
    if (database) await database.pool.end();
    if (container) await container.stop();
  });

  it('persists and retrieves projects and tasks, including status changes', async () => {
    const projects = new ProjectRepository(database.db);
    const tasks = new TaskRepository(database.db);
    const project = await projects.create({ name: 'ForgeLane', workspaceId: 'workspace-main' });
    const created = await tasks.create({ projectId: project.id, title: 'Persist task' });

    expect((await projects.getById(project.id))?.name).toBe('ForgeLane');
    expect(await projects.list()).toContainEqual(project);
    expect(created.status).toBe('open');

    await tasks.save({ ...created, status: 'review', updatedAt: new Date() });
    expect((await tasks.getById(created.id))?.status).toBe('review');
    expect(await tasks.listByProject(project.id)).toHaveLength(1);
  });

  it('deduplicates provider events and replays them in cursor order', async () => {
    const project = await new ProjectRepository(database.db).create({
      name: 'Events',
      workspaceId: 'workspace-main',
    });
    const task = await new TaskRepository(database.db).create({
      projectId: project.id,
      title: 'Event task',
    });
    const [execution] = await database.db
      .insert(schema.executions)
      .values({ taskId: task.id, provider: 'opencode', status: 'running' })
      .returning();
    if (!execution) throw new Error('Execution insert returned no row');

    const [session] = await database.db
      .insert(schema.agentSessions)
      .values({
        executionId: execution.id,
        provider: 'opencode',
        providerSessionId: 'session-events',
        title: 'Event session',
      })
      .returning();
    if (!session) throw new Error('Session insert returned no row');

    const events = new EventRepository(database.db);
    const input = {
      sessionId: session.id,
      provider: 'opencode',
      providerEventId: 'event-1',
      eventType: 'message.updated',
      payload: { messageId: 'message-1' },
    };

    const first = await events.append(input);
    const duplicate = await events.append(input);
    await events.append({ ...input, providerEventId: 'event-2', eventType: 'session.idle' });
    const replay = await events.listAfter(session.id, 0, 10);

    expect(first.inserted).toBe(true);
    expect(duplicate.inserted).toBe(false);
    expect(duplicate.event.id).toBe(first.event.id);
    expect(replay.map((event) => event.providerEventId)).toEqual(['event-1', 'event-2']);
  });

  it('persists approval resolution and makes repeated resolution idempotent', async () => {
    const project = await new ProjectRepository(database.db).create({
      name: 'Approvals',
      workspaceId: 'workspace-main',
    });
    const task = await new TaskRepository(database.db).create({
      projectId: project.id,
      title: 'Approval task',
    });
    const [execution] = await database.db
      .insert(schema.executions)
      .values({ taskId: task.id, provider: 'opencode', status: 'running' })
      .returning();
    if (!execution) throw new Error('Execution insert returned no row');

    const [session] = await database.db
      .insert(schema.agentSessions)
      .values({
        executionId: execution.id,
        provider: 'opencode',
        providerSessionId: 'session-approval',
        title: 'Approval session',
      })
      .returning();
    if (!session) throw new Error('Session insert returned no row');

    const approvals = new ApprovalRepository(database.db);
    const pending = await approvals.upsertPending({
      sessionId: session.id,
      providerRequestId: 'permission-1',
      kind: 'permission',
      title: 'Run tests',
      payload: { command: 'bun test' },
    });

    const resolved = await approvals.resolve(pending.id, {
      status: 'approved',
      resolution: { approved: true },
    });
    const repeated = await approvals.resolve(pending.id, {
      status: 'denied',
      resolution: { approved: false },
    });

    expect(resolved.status).toBe('approved');
    expect(repeated.status).toBe('approved');
    expect(repeated.resolution).toEqual({ approved: true });
    expect(await approvals.listPending()).toHaveLength(0);

    const nativePending = await approvals.upsertPending({
      sessionId: session.id,
      providerRequestId: 'form-native-1',
      kind: 'decision',
      title: 'Choose an approach',
      payload: { title: 'Choose an approach' },
    });
    await approvals.resolveByProviderRequestId({
      sessionId: session.id,
      providerRequestId: 'form-native-1',
      status: 'answered',
      resolution: { kind: 'decision', answer: { approach: 'Option A' } },
    });
    const nativeResolved = await approvals.getById(nativePending.id);
    expect(nativeResolved?.status).toBe('answered');
    expect(nativeResolved?.resolution).toEqual({
      kind: 'decision',
      answer: { approach: 'Option A' },
    });
    expect(await approvals.listPending()).toHaveLength(0);
  });

  it('creates one active execution, links its provider session, and moves the task through review', async () => {
    const projects = new ProjectRepository(database.db);
    const tasks = new TaskRepository(database.db);
    const project = await projects.create({
      name: 'Execution lifecycle',
      workspaceId: 'workspace-main',
    });
    const task = await tasks.create({ projectId: project.id, title: 'Implement a feature' });
    const executions = new ExecutionRepository(database.db);
    const sessions = new SessionRepository(database.db);

    const created = await executions.createStarting({
      id: '11111111-1111-4111-8111-111111111111',
      taskId: task.id,
      provider: 'opencode',
    });
    const duplicate = await executions.createStarting({
      id: '22222222-2222-4222-8222-222222222222',
      taskId: task.id,
      provider: 'opencode',
    });

    expect(created.created).toBe(true);
    expect(duplicate.created).toBe(false);
    expect(duplicate.execution.id).toBe(created.execution.id);

    const started = await executions.attachSessionAndStart({
      taskId: task.id,
      executionId: created.execution.id,
      provider: 'opencode',
      providerSessionId: 'provider-session-lifecycle',
      title: 'Implement a feature',
    });
    expect(started.task.status).toBe('in_progress');
    expect(started.execution.status).toBe('running');
    expect(await executions.listActiveSessions()).toContainEqual(
      expect.objectContaining({
        sessionId: started.session.id,
        providerSessionId: 'provider-session-lifecycle',
        workspaceId: 'workspace-main',
      }),
    );
    expect(
      (await sessions.getByProviderSessionId('opencode', 'provider-session-lifecycle'))?.id,
    ).toBe(started.session.id);

    const finished = await executions.finish(created.execution.id, 'completed');
    expect(finished.execution.status).toBe('completed');
    expect(finished.task?.status).toBe('review');

    const repeated = await executions.finish(created.execution.id, 'failed');
    expect(repeated.execution.status).toBe('completed');
    expect(repeated.task?.status).toBe('review');

    const followUp = await executions.createStarting({
      id: '33333333-3333-4333-8333-333333333333',
      taskId: task.id,
      provider: 'opencode',
    });
    const continued = await executions.attachSessionAndStart({
      taskId: task.id,
      executionId: followUp.execution.id,
      provider: 'opencode',
      providerSessionId: 'provider-session-follow-up',
      title: 'Implement a feature',
    });
    expect(continued.task.status).toBe('in_progress');
    expect(continued.task.currentExecutionId).toBe(followUp.execution.id);
    expect(continued.execution.status).toBe('running');
  });

  it('rejects projects without a workspace at the database boundary', async () => {
    await expect(
      database.db.execute(sql`INSERT INTO projects (name, workspace_id) VALUES ('Orphan', NULL)`),
    ).rejects.toThrow();
  });
});
