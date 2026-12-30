import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildServer } from './app';
import type { ServerDependencies } from './dependencies';

describe('HTTP API', () => {
  let dependencies: ServerDependencies;
  let app: Awaited<ReturnType<typeof buildServer>>;

  beforeEach(async () => {
    dependencies = {
      projects: {
        list: vi.fn().mockResolvedValue([]),
        create: vi.fn().mockResolvedValue({
          id: '11111111-1111-4111-8111-111111111111',
          name: 'ForgeLane',
          workspaceId: 'workspace-main',
          createdAt: new Date('2026-12-05T00:00:00.000Z'),
          updatedAt: new Date('2026-12-05T00:00:00.000Z'),
        }),
        getById: vi.fn().mockResolvedValue(null),
      },
      tasks: {
        create: vi.fn(),
        getById: vi.fn().mockResolvedValue(null),
        listByProject: vi.fn().mockResolvedValue([]),
        save: vi.fn(),
        updateContent: vi.fn(),
      },
      labels: {
        listByProject: vi.fn().mockResolvedValue([]),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
      events: {
        listAfter: vi.fn().mockResolvedValue([]),
      },
      eventBus: {
        subscribe: vi.fn().mockReturnValue(() => undefined),
      },
      hostAuth: {
        authenticate: vi.fn(
          async (token: string | undefined) => token === 'host-secret-123456789012345678901234',
        ),
      },
      hostEventIngest: { handle: vi.fn().mockResolvedValue({ accepted: true, duplicate: false }) },
      executionService: {
        listWorkspaces: vi.fn().mockResolvedValue([{ workspaceId: 'workspace-main' }]),
        listModelsForTask: vi.fn().mockResolvedValue([{ id: 'gpt-6', providerId: 'openai' }]),
        startTask: vi.fn().mockResolvedValue({
          execution: { id: '33333333-3333-4333-8333-333333333333', status: 'running' },
          session: { id: '44444444-4444-4444-8444-444444444444' },
          task: { id: '22222222-2222-4222-8222-222222222222', status: 'in_progress' },
          alreadyRunning: false,
        }),
        getSessionContext: vi.fn().mockResolvedValue({
          session: {
            id: '44444444-4444-4444-8444-444444444444',
            title: 'Feature',
            provider: 'opencode',
          },
          execution: { id: '33333333-3333-4333-8333-333333333333', status: 'running' },
          task: { id: '22222222-2222-4222-8222-222222222222', status: 'in_progress' },
        }),
        sendMessage: vi.fn().mockResolvedValue({ messageId: 'msg-1' }),
        stopSession: vi.fn().mockResolvedValue({ stopped: true }),
        getOpenCodeStatus: vi.fn().mockResolvedValue({
          state: 'connected',
          autoConnect: true,
          version: '2.4.5',
          activeExecutions: 0,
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
      approvalService: {
        listPending: vi.fn().mockResolvedValue([]),
        listPendingBySession: vi.fn().mockResolvedValue([]),
        resolve: vi
          .fn()
          .mockResolvedValue({ approval: { id: 'approval-1' }, alreadyResolved: false }),
      },
      reviewService: {
        approve: vi
          .fn()
          .mockResolvedValue({ id: '22222222-2222-4222-8222-222222222222', status: 'done' }),
        requestChanges: vi.fn().mockResolvedValue({
          task: { id: '22222222-2222-4222-8222-222222222222', status: 'in_progress' },
          execution: { id: '33333333-3333-4333-8333-333333333333', status: 'running' },
          session: { id: '44444444-4444-4444-8444-444444444444' },
        }),
      },
    } as unknown as ServerDependencies;
    app = await buildServer(dependencies);
  });

  afterEach(async () => {
    await app.close();
  });

  it('allows local API requests without a browser access token', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/projects',
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([]);
    expect(dependencies.projects.list).toHaveBeenCalledOnce();
  });

  it('validates and creates a project', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: { name: 'ForgeLane', workspaceId: 'workspace-main' },
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ name: 'ForgeLane', workspaceId: 'workspace-main' });
    expect(dependencies.projects.create).toHaveBeenCalledWith({
      name: 'ForgeLane',
      workspaceId: 'workspace-main',
    });
  });

  it('rejects malformed project payloads', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: { name: '   ' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: 'validation_error' });
  });

  it('does not create a task for a project that does not exist', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/projects/11111111-1111-4111-8111-111111111111/tasks',
      payload: { title: 'A task' },
    });

    expect(response.statusCode).toBe(404);
    expect(dependencies.tasks.create).not.toHaveBeenCalled();
  });

  it('creates a task only after verifying its parent project', async () => {
    const project = {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'ForgeLane',
      workspaceId: null,
      createdAt: new Date('2026-12-05T00:00:00.000Z'),
      updatedAt: new Date('2026-12-05T00:00:00.000Z'),
    };
    const task = {
      id: '22222222-2222-4222-8222-222222222222',
      projectId: project.id,
      title: 'Implement API',
      description: null,
      status: 'open',
      currentExecutionId: null,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
    };
    dependencies.projects.getById = vi.fn().mockResolvedValue(project);
    dependencies.tasks.create = vi.fn().mockResolvedValue(task);

    const response = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/tasks`,
      payload: { title: 'Implement API' },
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ id: task.id, status: 'open' });
    expect(dependencies.tasks.create).toHaveBeenCalledWith({
      projectId: project.id,
      title: 'Implement API',
    });
  });

  it('updates task description and checklist only through an explicit patch', async () => {
    const task = {
      id: '22222222-2222-4222-8222-222222222222',
      projectId: '11111111-1111-4111-8111-111111111111',
      title: 'Implement API',
      description: 'Original context',
      checklist: [],
      status: 'open',
      currentExecutionId: null,
      createdAt: new Date('2026-12-05T00:00:00.000Z'),
      updatedAt: new Date('2026-12-05T00:00:00.000Z'),
    };
    dependencies.tasks.updateContent = vi.fn().mockImplementation(async (_taskId, input) => ({
      ...task,
      ...input,
      updatedAt: new Date('2026-12-09T00:00:00.000Z'),
    }));

    const response = await app.inject({
      method: 'PATCH',
      url: `/api/tasks/${task.id}`,
      payload: {
        description: 'Approved agent proposal',
        checklist: [
          {
            id: '55555555-5555-4555-8555-555555555555',
            text: 'Add regression tests',
            completed: false,
          },
        ],
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      description: 'Approved agent proposal',
      checklist: [{ text: 'Add regression tests', completed: false }],
    });
    expect(dependencies.tasks.updateContent).toHaveBeenCalledWith(task.id, {
      description: 'Approved agent proposal',
      checklist: [
        {
          id: '55555555-5555-4555-8555-555555555555',
          text: 'Add regression tests',
          completed: false,
        },
      ],
    });
  });

  it('rejects invalid checklist updates without mutating the task', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/tasks/22222222-2222-4222-8222-222222222222',
      payload: { checklist: [{ id: 'not-a-uuid', text: '', completed: 'no' }] },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: 'validation_error' });
    expect(dependencies.tasks.updateContent).not.toHaveBeenCalled();
  });

  it('lists and creates project-scoped labels after validating the project', async () => {
    const project = { id: '11111111-1111-4111-8111-111111111111', name: 'ForgeLane' };
    const label = {
      id: '55555555-5555-4555-8555-555555555555',
      projectId: project.id,
      name: 'Bug',
      color: '#d94b4b',
    };
    vi.mocked(dependencies.projects.getById).mockResolvedValue(project as never);
    vi.mocked(dependencies.labels.create).mockResolvedValue(label);
    vi.mocked(dependencies.labels.listByProject).mockResolvedValue([label]);

    const created = await app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/labels`,
      payload: { name: ' Bug ', color: '#d94b4b' },
    });
    const listed = await app.inject({ method: 'GET', url: `/api/projects/${project.id}/labels` });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toEqual(label);
    expect(dependencies.labels.create).toHaveBeenCalledWith({
      projectId: project.id,
      name: 'Bug',
      color: '#d94b4b',
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json()).toEqual([label]);
  });

  it('updates and deletes only labels addressed within the project', async () => {
    const projectId = '11111111-1111-4111-8111-111111111111';
    const labelId = '55555555-5555-4555-8555-555555555555';
    const label = { id: labelId, projectId, name: 'Urgent', color: '#ff9900' };
    vi.mocked(dependencies.projects.getById).mockResolvedValue({ id: projectId } as never);
    vi.mocked(dependencies.labels.update).mockResolvedValue(label);
    vi.mocked(dependencies.labels.delete).mockResolvedValue(true);
    const updated = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${projectId}/labels/${labelId}`,
      payload: { name: 'Urgent', color: '#ff9900' },
    });
    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${projectId}/labels/${labelId}`,
    });
    expect(updated.statusCode).toBe(200);
    expect(dependencies.labels.update).toHaveBeenCalledWith(projectId, labelId, {
      name: 'Urgent',
      color: '#ff9900',
    });
    expect(deleted.statusCode).toBe(204);
    expect(dependencies.labels.delete).toHaveBeenCalledWith(projectId, labelId);
  });

  it('persists due-date and label metadata through task PATCH and rejects impossible dates', async () => {
    const task = {
      id: '22222222-2222-4222-8222-222222222222',
      projectId: '11111111-1111-4111-8111-111111111111',
      title: 'Implement API',
      description: null,
      checklist: [],
      labels: [],
      dueDate: '2026-12-24',
      status: 'open',
      currentExecutionId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    vi.mocked(dependencies.tasks.updateContent).mockResolvedValue(task as never);
    const updated = await app.inject({
      method: 'PATCH',
      url: `/api/tasks/${task.id}`,
      payload: { dueDate: '2026-12-24', labelIds: ['55555555-5555-4555-8555-555555555555'] },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({ dueDate: '2026-12-24', labels: [] });
    expect(dependencies.tasks.updateContent).toHaveBeenCalledWith(task.id, {
      dueDate: '2026-12-24',
      labelIds: ['55555555-5555-4555-8555-555555555555'],
    });

    vi.mocked(dependencies.tasks.updateContent).mockResolvedValue({
      ...task,
      dueDate: null,
    } as never);
    const cleared = await app.inject({
      method: 'PATCH',
      url: `/api/tasks/${task.id}`,
      payload: { dueDate: null },
    });
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json()).toMatchObject({ dueDate: null });
    expect(dependencies.tasks.updateContent).toHaveBeenLastCalledWith(task.id, { dueDate: null });

    const invalid = await app.inject({
      method: 'PATCH',
      url: `/api/tasks/${task.id}`,
      payload: { dueDate: '2026-02-30' },
    });
    expect(invalid.statusCode).toBe(400);
    expect(dependencies.tasks.updateContent).toHaveBeenCalledTimes(2);
  });

  it('keeps the health endpoint available without authentication', async () => {
    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
  });

  it('rejects malformed project identifiers before repository access', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/projects/not-a-uuid',
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: 'validation_error' });
    expect(dependencies.projects.getById).not.toHaveBeenCalled();
  });

  it('rejects malformed SSE cursors before opening a stream', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/sessions/11111111-1111-4111-8111-111111111111/events?after=-1',
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: 'validation_error' });
  });

  it('starts an execution with the selected provider model', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/tasks/22222222-2222-4222-8222-222222222222/executions',
      payload: { model: { providerId: 'openai', modelId: 'gpt-6' } },
    });
    expect(response.statusCode).toBe(201);
    expect(vi.mocked(dependencies.executionService.startTask)).toHaveBeenCalledWith(
      '22222222-2222-4222-8222-222222222222',
      { model: { providerId: 'openai', modelId: 'gpt-6' } },
    );
  });

  it('lists registered workspaces without exposing host filesystem paths', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/workspaces',
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([{ workspaceId: 'workspace-main' }]);
    expect(response.body).not.toContain('D:\\');
  });

  it('returns global OpenCode connection status and active execution count', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/integrations/opencode' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      state: 'connected',
      autoConnect: true,
      version: '2.4.5',
      activeExecutions: 0,
    });
    expect(dependencies.executionService.getOpenCodeStatus).toHaveBeenCalledOnce();
  });

  it('proxies OpenCode connect and auto-connect actions', async () => {
    const connect = await app.inject({
      method: 'POST',
      url: '/api/integrations/opencode/connect',
    });
    const autoConnect = await app.inject({
      method: 'PUT',
      url: '/api/integrations/opencode/auto-connect',
      payload: { enabled: true },
    });

    expect(connect.statusCode).toBe(200);
    expect(autoConnect.statusCode).toBe(200);
    expect(dependencies.executionService.connectOpenCode).toHaveBeenCalledOnce();
    expect(dependencies.executionService.setOpenCodeAutoConnect).toHaveBeenCalledWith(true);
  });

  it('rejects invalid auto-connect settings', async () => {
    const response = await app.inject({
      method: 'PUT',
      url: '/api/integrations/opencode/auto-connect',
      payload: { enabled: 'true' },
    });

    expect(response.statusCode).toBe(400);
    expect(dependencies.executionService.setOpenCodeAutoConnect).not.toHaveBeenCalled();
  });

  it('sends a follow-up message to the internal ForgeLane session', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/sessions/44444444-4444-4444-8444-444444444444/messages',
      payload: { text: 'Continue', model: { providerId: 'openai', modelId: 'gpt-6' } },
    });
    expect(response.statusCode).toBe(202);
    expect(vi.mocked(dependencies.executionService.sendMessage)).toHaveBeenCalledWith(
      '44444444-4444-4444-8444-444444444444',
      { text: 'Continue', model: { providerId: 'openai', modelId: 'gpt-6' } },
    );
  });

  it('requires the separate Host secret for provider event ingestion', async () => {
    const unauthorized = await app.inject({
      method: 'POST',
      url: '/api/host/events',
      payload: {
        type: 'provider.event',
        provider: 'opencode',
        sessionId: 'ses_1',
        eventType: 'message.updated',
        payload: {},
      },
    });
    expect(unauthorized.statusCode).toBe(401);

    const accepted = await app.inject({
      method: 'POST',
      url: '/api/host/events',
      headers: { authorization: 'Bearer host-secret-123456789012345678901234' },
      payload: {
        type: 'provider.event',
        provider: 'opencode',
        sessionId: 'ses_1',
        eventType: 'message.updated',
        payload: {},
      },
    });
    expect(accepted.statusCode).toBe(202);
    expect(vi.mocked(dependencies.hostEventIngest.handle)).toHaveBeenCalledOnce();
  });

  it('lists the global Action Required inbox', async () => {
    vi.mocked(dependencies.approvalService.listPending).mockResolvedValue([
      {
        id: '55555555-5555-4555-8555-555555555555',
        sessionId: '44444444-4444-4444-8444-444444444444',
        sessionTitle: 'Implement feature',
        kind: 'permission',
        title: 'bash',
        payload: { data: { resources: ['src/**'] } },
        createdAt: new Date('2026-12-05T10:00:00.000Z'),
      },
    ] as never);
    const response = await app.inject({
      method: 'GET',
      url: '/api/action-required',
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject([
      {
        sessionTitle: 'Implement feature',
        kind: 'permission',
        title: 'bash',
        payload: { data: { resources: ['src/**'] } },
      },
    ]);
  });

  it('resolves a permission through the approval service', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/approvals/55555555-5555-4555-8555-555555555555/resolve',
      payload: { kind: 'permission', decision: 'once' },
    });
    expect(response.statusCode).toBe(200);
    expect(vi.mocked(dependencies.approvalService.resolve)).toHaveBeenCalledWith(
      '55555555-5555-4555-8555-555555555555',
      { kind: 'permission', decision: 'once' },
    );
  });

  it('approves a task review through the review service', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/tasks/22222222-2222-4222-8222-222222222222/review/approve',
    });
    expect(response.statusCode).toBe(200);
    expect(vi.mocked(dependencies.reviewService.approve)).toHaveBeenCalledWith(
      '22222222-2222-4222-8222-222222222222',
    );
  });

  it('persists an allowed manual task status transition through the domain lifecycle', async () => {
    const task = {
      id: '22222222-2222-4222-8222-222222222222',
      projectId: '11111111-1111-4111-8111-111111111111',
      title: 'Manual completion',
      description: null,
      checklist: [],
      labels: [],
      dueDate: null,
      status: 'open' as const,
      currentExecutionId: null,
      createdAt: new Date('2026-12-05T00:00:00.000Z'),
      updatedAt: new Date('2026-12-05T00:00:00.000Z'),
    };
    vi.mocked(dependencies.tasks.getById).mockResolvedValue(task as never);
    vi.mocked(dependencies.tasks.save).mockImplementation(async (updated) => updated as never);

    const response = await app.inject({
      method: 'POST',
      url: `/api/tasks/${task.id}/transitions`,
      payload: { command: 'manual_move', targetStatus: 'done' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: 'done' });
    expect(dependencies.tasks.save).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'done' }),
    );
  });

  it('rejects manual task status transitions outside the workflow matrix', async () => {
    const task = {
      id: '22222222-2222-4222-8222-222222222222',
      projectId: '11111111-1111-4111-8111-111111111111',
      title: 'Invalid transition',
      description: null,
      checklist: [],
      labels: [],
      dueDate: null,
      status: 'open' as const,
      currentExecutionId: null,
      createdAt: new Date('2026-12-05T00:00:00.000Z'),
      updatedAt: new Date('2026-12-05T00:00:00.000Z'),
    };
    vi.mocked(dependencies.tasks.getById).mockResolvedValue(task as never);

    const response = await app.inject({
      method: 'POST',
      url: `/api/tasks/${task.id}/transitions`,
      payload: { command: 'manual_move', targetStatus: 'review' },
    });

    expect(response.statusCode).toBe(409);
    expect(dependencies.tasks.save).not.toHaveBeenCalled();
  });

  it('starts a new execution for a review request-changes action', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/tasks/22222222-2222-4222-8222-222222222222/review/request-changes',
      payload: { feedback: 'Please add integration tests' },
    });
    expect(response.statusCode).toBe(201);
    expect(vi.mocked(dependencies.reviewService.requestChanges)).toHaveBeenCalledWith(
      '22222222-2222-4222-8222-222222222222',
      { feedback: 'Please add integration tests' },
    );
  });
});
