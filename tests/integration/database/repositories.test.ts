import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { inArray, sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase } from '../../../packages/database/src/client';
import { ApprovalRepository } from '../../../packages/database/src/repositories/approval.repository';
import { EventRepository } from '../../../packages/database/src/repositories/event.repository';
import { ExecutionRepository } from '../../../packages/database/src/repositories/execution.repository';
import { ProjectRepository } from '../../../packages/database/src/repositories/project.repository';
import { ProjectLabelRepository } from '../../../packages/database/src/repositories/project-label.repository';
import { SessionRepository } from '../../../packages/database/src/repositories/session.repository';
import {
  TaskLabelScopeError,
  TaskRepository,
} from '../../../packages/database/src/repositories/task.repository';
import * as schema from '../../../packages/database/src/schema';

describe('PostgreSQL repositories', () => {
  let container: StartedPostgreSqlContainer | undefined;
  let database: ReturnType<typeof createDatabase>;
  const createdProjectIds: string[] = [];

  async function createTrackedProject(input: { name: string; workspaceId: string }) {
    const project = await new ProjectRepository(database.db).create(input);
    createdProjectIds.push(project.id);
    return project;
  }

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
    // TEST_DATABASE_URL may point at a developer database. Remove only rows created
    // by this test run; project/task foreign keys cascade from these exact IDs.
    if (database && createdProjectIds.length > 0) {
      await database.db
        .delete(schema.projects)
        .where(inArray(schema.projects.id, createdProjectIds));
    }
    if (database) await database.pool.end();
    if (container) await container.stop();
  });

  it('persists and retrieves projects and tasks, including status changes', async () => {
    const projects = new ProjectRepository(database.db);
    const tasks = new TaskRepository(database.db);
    const project = await createTrackedProject({
      name: 'ForgeLane',
      workspaceId: 'workspace-main',
    });
    const created = await tasks.create({ projectId: project.id, title: 'Persist task' });

    expect((await projects.getById(project.id))?.name).toBe('ForgeLane');
    expect(await projects.list()).toContainEqual(project);
    expect(created.status).toBe('open');

    await tasks.save({ ...created, status: 'review', updatedAt: new Date() });
    expect((await tasks.getById(created.id))?.status).toBe('review');
    expect(await tasks.listByProject(project.id)).toHaveLength(1);
  });

  it('persists due dates and project labels, preserves them through lifecycle saves, and scopes associations', async () => {
    const tasks = new TaskRepository(database.db);
    const labels = new ProjectLabelRepository(database.db);
    const project = await createTrackedProject({
      name: 'Board metadata',
      workspaceId: 'workspace-main',
    });
    const otherProject = await createTrackedProject({
      name: 'Other project',
      workspaceId: 'workspace-main',
    });
    const task = await tasks.create({ projectId: project.id, title: 'Board card' });
    const bug = await labels.create({ projectId: project.id, name: 'Bug', color: '#d94b4b' });
    const urgent = await labels.create({ projectId: project.id, name: 'Urgent', color: '#ff9900' });
    const foreign = await labels.create({
      projectId: otherProject.id,
      name: 'Foreign',
      color: '#333333',
    });

    const saved = await tasks.updateContent(task.id, {
      dueDate: '2026-12-24',
      labelIds: [bug.id, urgent.id],
    });
    expect(saved?.dueDate).toBe('2026-12-24');
    expect(saved?.labels.map((label) => label.name)).toEqual(['Bug', 'Urgent']);
    expect((await tasks.getById(task.id))?.labels).toHaveLength(2);
    expect((await tasks.listByProject(project.id))[0]?.dueDate).toBe('2026-12-24');

    if (!saved) throw new Error('Updated task was not returned');
    await tasks.save({ ...saved, status: 'review', updatedAt: new Date() });
    expect(await tasks.getById(task.id)).toMatchObject({
      dueDate: '2026-12-24',
      labels: [bug, urgent],
    });
    await expect(tasks.updateContent(task.id, { labelIds: [foreign.id] })).rejects.toBeInstanceOf(
      TaskLabelScopeError,
    );
    expect(await tasks.getById(task.id)).toMatchObject({
      dueDate: '2026-12-24',
      labels: [bug, urgent],
    });

    expect(await labels.delete(project.id, bug.id)).toBe(true);
    expect(await tasks.getById(task.id)).toMatchObject({ labels: [urgent], title: 'Board card' });
    await tasks.updateContent(task.id, { dueDate: null, labelIds: [] });
    expect(await tasks.getById(task.id)).toMatchObject({ dueDate: null, labels: [] });
  });

  it('deduplicates provider events and replays them in cursor order', async () => {
    const project = await createTrackedProject({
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
        providerSessionId: `session-events-${randomUUID()}`,
        title: 'Event session',
      })
      .returning();
    if (!session) throw new Error('Session insert returned no row');

    const events = new EventRepository(database.db);
    const input = {
      sessionId: session.id,
      provider: 'opencode',
      providerEventId: `event-1-${randomUUID()}`,
      eventType: 'message.updated',
      payload: { messageId: 'message-1' },
    };

    const first = await events.append(input);
    const duplicate = await events.append(input);
    const secondEventId = `event-2-${randomUUID()}`;
    await events.append({ ...input, providerEventId: secondEventId, eventType: 'session.idle' });
    const replay = await events.listAfter(session.id, 0, 10);

    expect(first.inserted).toBe(true);
    expect(duplicate.inserted).toBe(false);
    expect(duplicate.event.id).toBe(first.event.id);
    expect(replay.map((event) => event.providerEventId)).toEqual([
      input.providerEventId,
      secondEventId,
    ]);
  });

  it('persists approval resolution and makes repeated resolution idempotent', async () => {
    const project = await createTrackedProject({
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
        providerSessionId: `session-approval-${randomUUID()}`,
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
    const tasks = new TaskRepository(database.db);
    const project = await createTrackedProject({
      name: 'Execution lifecycle',
      workspaceId: 'workspace-main',
    });
    const task = await tasks.create({ projectId: project.id, title: 'Implement a feature' });
    const executions = new ExecutionRepository(database.db);
    const sessions = new SessionRepository(database.db);

    const created = await executions.createStarting({
      id: randomUUID(),
      taskId: task.id,
      provider: 'opencode',
    });
    const duplicate = await executions.createStarting({
      id: randomUUID(),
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
      providerSessionId: `provider-session-lifecycle-${randomUUID()}`,
      title: 'Implement a feature',
    });
    expect(started.task.status).toBe('in_progress');
    expect(started.execution.status).toBe('running');
    expect(await executions.listActiveSessions()).toContainEqual(
      expect.objectContaining({
        sessionId: started.session.id,
        providerSessionId: started.session.providerSessionId,
        workspaceId: 'workspace-main',
      }),
    );
    expect(
      (await sessions.getByProviderSessionId('opencode', started.session.providerSessionId))?.id,
    ).toBe(started.session.id);

    const finished = await executions.finish(created.execution.id, 'completed');
    expect(finished.execution.status).toBe('completed');
    expect(finished.task?.status).toBe('review');

    const repeated = await executions.finish(created.execution.id, 'failed');
    expect(repeated.execution.status).toBe('completed');
    expect(repeated.task?.status).toBe('review');

    const followUp = await executions.createStarting({
      id: randomUUID(),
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
