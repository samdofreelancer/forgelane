import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HostAuth } from './host-auth';
import { buildHostServer } from './host-server';
import { WorkspaceRegistry } from './runtime/workspace-registry';

describe('Agent Host boundary', () => {
  let directory: string;
  afterEach(async () => {
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  async function setup() {
    directory = await mkdtemp(join(tmpdir(), 'forgelane-host-test-'));
    const workspaces = await WorkspaceRegistry.fromEntries({
      'workspace-main': directory,
    });
    const executionManager = {
      listModels: vi
        .fn()
        .mockResolvedValue([{ id: 'gpt-6', providerId: 'openai', name: 'GPT-6', enabled: true }]),
      listPendingApprovals: vi
        .fn()
        .mockResolvedValue({ permissions: [], questions: [], status: 'running' }),
      execute: vi.fn().mockResolvedValue({
        executionId: '11111111-1111-4111-8111-111111111111',
        sessionId: 'ses_1',
      }),
      resumeSession: vi.fn().mockResolvedValue({ sessionId: 'ses_1' }),
      sendMessage: vi.fn().mockResolvedValue({ messageId: 'msg_1' }),
      stopSession: vi.fn().mockResolvedValue({ stopped: true }),
      resolveApproval: vi.fn().mockResolvedValue({ resolved: true }),
    };
    const app = await buildHostServer({
      auth: new HostAuth('host-secret-123456789012345678901234'),
      workspaces,
      executionManager,
    });
    return { app, executionManager };
  }

  it('rejects commands without the per-install Host secret', async () => {
    const { app } = await setup();
    const response = await app.inject({
      method: 'POST',
      url: '/commands',
      payload: { type: 'create_execution' },
    });
    expect(response.statusCode).toBe(401);
    await app.close();
  });

  it('dispatches a create command using only the registered workspace ID', async () => {
    const { app, executionManager } = await setup();
    const response = await app.inject({
      method: 'POST',
      url: '/commands',
      headers: { authorization: 'Bearer host-secret-123456789012345678901234' },
      payload: {
        type: 'create_execution',
        executionId: '11111111-1111-4111-8111-111111111111',
        workspaceId: 'workspace-main',
        title: 'Implement feature',
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      executionId: '11111111-1111-4111-8111-111111111111',
      sessionId: 'ses_1',
    });
    expect(executionManager.execute).toHaveBeenCalledWith(
      expect.objectContaining({ executionId: '11111111-1111-4111-8111-111111111111' }),
      directory,
    );
    await app.close();
  });

  it('rejects unregistered workspaces and never accepts a caller-supplied directory', async () => {
    const { app, executionManager } = await setup();
    const unknown = await app.inject({
      method: 'POST',
      url: '/commands',
      headers: { authorization: 'Bearer host-secret-123456789012345678901234' },
      payload: {
        type: 'create_execution',
        executionId: '22222222-2222-4222-8222-222222222222',
        workspaceId: 'workspace-unknown',
        title: 'Unsafe',
      },
    });
    expect(unknown.statusCode).toBe(404);

    const arbitraryPath = await app.inject({
      method: 'POST',
      url: '/commands',
      headers: { authorization: 'Bearer host-secret-123456789012345678901234' },
      payload: {
        type: 'create_execution',
        executionId: '33333333-3333-4333-8333-333333333333',
        workspaceId: 'workspace-main',
        directory: 'C:/arbitrary/path',
        title: 'Unsafe',
      },
    });
    expect(arbitraryPath.statusCode).toBe(400);
    expect(executionManager.execute).not.toHaveBeenCalled();
    await app.close();
  });

  it('returns a capability error instead of a generic server failure', async () => {
    const { app, executionManager } = await setup();
    vi.mocked(executionManager.execute).mockRejectedValueOnce(
      new (await import('./runtime/execution-manager')).UnsupportedProviderCapabilityError(
        'structured questions',
      ),
    );

    const response = await app.inject({
      method: 'POST',
      url: '/commands',
      headers: { authorization: 'Bearer host-secret-123456789012345678901234' },
      payload: {
        type: 'resolve_approval',
        kind: 'question',
        workspaceId: 'workspace-main',
        sessionId: 'ses_1',
        requestId: 'form_1',
        answer: { decision: 'yes' },
      },
    });

    expect(response.statusCode).toBe(501);
    expect(response.json()).toMatchObject({ error: 'unsupported_capability' });
    await app.close();
  });

  it('keeps health checks public', async () => {
    const { app } = await setup();
    const response = await app.inject({ method: 'GET', url: '/health' });
    expect(response.statusCode).toBe(200);
    await app.close();
  });

  it('lists registered workspace IDs without leaking canonical filesystem paths', async () => {
    const { app } = await setup();
    const response = await app.inject({
      method: 'GET',
      url: '/workspaces',
      headers: { authorization: 'Bearer host-secret-123456789012345678901234' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([{ workspaceId: 'workspace-main' }]);
    expect(response.body).not.toContain(directory);
    await app.close();
  });

  it('lists models only for a registered workspace', async () => {
    const { app, executionManager } = await setup();
    const response = await app.inject({
      method: 'GET',
      url: '/workspaces/workspace-main/models',
      headers: { authorization: 'Bearer host-secret-123456789012345678901234' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject([{ id: 'gpt-6', providerId: 'openai' }]);
    expect(executionManager.listModels).toHaveBeenCalledWith(directory);
    await app.close();
  });

  it('reconciles pending provider approvals only for a registered workspace', async () => {
    const { app, executionManager } = await setup();
    const response = await app.inject({
      method: 'GET',
      url: '/workspaces/workspace-main/sessions/ses_1/approvals',
      headers: { authorization: 'Bearer host-secret-123456789012345678901234' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ permissions: [], questions: [], status: 'running' });
    expect(executionManager.listPendingApprovals).toHaveBeenCalledWith('ses_1');
    await app.close();
  });
});
