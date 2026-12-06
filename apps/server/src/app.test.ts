import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildServer } from './app';
import { StaticTokenAuthAdapter } from './auth/local-auth';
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
          workspaceId: null,
          createdAt: new Date('2026-12-05T00:00:00.000Z'),
          updatedAt: new Date('2026-12-05T00:00:00.000Z'),
        }),
        getById: vi.fn().mockResolvedValue(null),
      },
      tasks: {
        create: vi.fn(),
        getById: vi.fn().mockResolvedValue(null),
        listByProject: vi.fn().mockResolvedValue([]),
      },
      events: {
        listAfter: vi.fn().mockResolvedValue([]),
      },
      eventBus: {
        subscribe: vi.fn().mockReturnValue(() => undefined),
      },
      auth: new StaticTokenAuthAdapter('test-secret-123456789012345678901234'),
      tailscaleAuth: { allowedUsers: ['owner@example.com'] },
      hostAuth: new StaticTokenAuthAdapter('host-secret-123456789012345678901234'),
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

  it('rejects requests without the local bearer token', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/projects' });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ error: 'unauthorized' });
  });

  it('lists projects for an authenticated local user', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { authorization: 'Bearer test-secret-123456789012345678901234' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([]);
    expect(dependencies.projects.list).toHaveBeenCalledOnce();
  });

  it('authenticates an allowlisted Tailscale identity without a browser token', async () => {
    const session = await app.inject({
      method: 'GET',
      url: '/api/auth/session',
      headers: { 'tailscale-user-login': 'OWNER@example.com' },
    });
    expect(session.statusCode).toBe(200);
    expect(session.json()).toEqual({ authenticated: true });

    const response = await app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { 'tailscale-user-login': 'owner@example.com' },
    });
    expect(response.statusCode).toBe(200);
  });

  it('does not authenticate an unapproved Tailscale identity', async () => {
    const session = await app.inject({
      method: 'GET',
      url: '/api/auth/session',
      headers: { 'tailscale-user-login': 'other@example.com' },
    });
    expect(session.statusCode).toBe(200);
    expect(session.json()).toEqual({ authenticated: false });

    const response = await app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { 'tailscale-user-login': 'other@example.com' },
    });
    expect(response.statusCode).toBe(401);
  });

  it('validates and creates a project', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/projects',
      headers: { authorization: 'Bearer test-secret-123456789012345678901234' },
      payload: { name: 'ForgeLane' },
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ name: 'ForgeLane', workspaceId: null });
    expect(dependencies.projects.create).toHaveBeenCalledWith({
      name: 'ForgeLane',
      workspaceId: null,
    });
  });

  it('rejects malformed project payloads', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/projects',
      headers: { authorization: 'Bearer test-secret-123456789012345678901234' },
      payload: { name: '   ' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: 'validation_error' });
  });

  it('does not create a task for a project that does not exist', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/projects/11111111-1111-4111-8111-111111111111/tasks',
      headers: { authorization: 'Bearer test-secret-123456789012345678901234' },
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
      headers: { authorization: 'Bearer test-secret-123456789012345678901234' },
      payload: { title: 'Implement API' },
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ id: task.id, status: 'open' });
    expect(dependencies.tasks.create).toHaveBeenCalledWith({
      projectId: project.id,
      title: 'Implement API',
    });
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
      headers: { authorization: 'Bearer test-secret-123456789012345678901234' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: 'validation_error' });
    expect(dependencies.projects.getById).not.toHaveBeenCalled();
  });

  it('rejects malformed SSE cursors before opening a stream', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/sessions/11111111-1111-4111-8111-111111111111/events?after=-1',
      headers: { authorization: 'Bearer test-secret-123456789012345678901234' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: 'validation_error' });
  });

  it('rejects an invalid bearer token', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { authorization: 'Bearer incorrect-token' },
    });

    expect(response.statusCode).toBe(401);
    expect(dependencies.projects.list).not.toHaveBeenCalled();
  });

  it('creates an HttpOnly browser session cookie and accepts it for API requests', async () => {
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/session',
      payload: { token: 'test-secret-123456789012345678901234' },
    });

    expect(login.statusCode).toBe(200);
    expect(login.json()).toEqual({ authenticated: true });
    const cookie = login.headers['set-cookie'];
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');

    const response = await app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { cookie: (Array.isArray(cookie) ? cookie[0] : cookie)?.split(';')[0] ?? '' },
    });

    expect(response.statusCode).toBe(200);
  });

  it('rejects invalid login credentials without creating a session', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/session',
      payload: { token: 'wrong-token-123456789012345678901234' },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ error: 'invalid_credentials' });
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('starts an execution with the selected provider model', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/tasks/22222222-2222-4222-8222-222222222222/executions',
      headers: { authorization: 'Bearer test-secret-123456789012345678901234' },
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
      headers: { authorization: 'Bearer test-secret-123456789012345678901234' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([{ workspaceId: 'workspace-main' }]);
    expect(response.body).not.toContain('D:\\');
  });

  it('sends a follow-up message to the internal ForgeLane session', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/sessions/44444444-4444-4444-8444-444444444444/messages',
      headers: { authorization: 'Bearer test-secret-123456789012345678901234' },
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
      headers: { authorization: 'Bearer test-secret-123456789012345678901234' },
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
        createdAt: new Date('2026-12-05T10:00:00.000Z'),
      },
    ] as never);
    const response = await app.inject({
      method: 'GET',
      url: '/api/action-required',
      headers: { authorization: 'Bearer test-secret-123456789012345678901234' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject([
      { sessionTitle: 'Implement feature', kind: 'permission', title: 'bash' },
    ]);
  });

  it('resolves a permission through the approval service', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/approvals/55555555-5555-4555-8555-555555555555/resolve',
      headers: { authorization: 'Bearer test-secret-123456789012345678901234' },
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
      headers: { authorization: 'Bearer test-secret-123456789012345678901234' },
    });
    expect(response.statusCode).toBe(200);
    expect(vi.mocked(dependencies.reviewService.approve)).toHaveBeenCalledWith(
      '22222222-2222-4222-8222-222222222222',
    );
  });

  it('starts a new execution for a review request-changes action', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/tasks/22222222-2222-4222-8222-222222222222/review/request-changes',
      headers: { authorization: 'Bearer test-secret-123456789012345678901234' },
      payload: { feedback: 'Please add integration tests' },
    });
    expect(response.statusCode).toBe(201);
    expect(vi.mocked(dependencies.reviewService.requestChanges)).toHaveBeenCalledWith(
      '22222222-2222-4222-8222-222222222222',
      { feedback: 'Please add integration tests' },
    );
  });
});
