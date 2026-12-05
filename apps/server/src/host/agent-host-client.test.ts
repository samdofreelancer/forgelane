import { describe, expect, it, vi } from 'vitest';
import { AgentHostClient } from './agent-host-client';

describe('AgentHostClient', () => {
  it('uses the per-install bearer secret for workspace discovery', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(JSON.stringify([{ workspaceId: 'repo-main' }]), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    const client = new AgentHostClient({
      baseUrl: 'http://127.0.0.1:4321/',
      token: 'host-secret-123456789012345678901234',
      fetcher,
    });

    await expect(client.listWorkspaces()).resolves.toEqual([{ workspaceId: 'repo-main' }]);
    expect(fetcher).toHaveBeenCalledWith(
      'http://127.0.0.1:4321/workspaces',
      expect.objectContaining({
        headers: { authorization: 'Bearer host-secret-123456789012345678901234' },
      }),
    );
  });

  it('sends a create-session command without an initial prompt', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ executionId: '11111111-1111-4111-8111-111111111111', sessionId: 'ses_1' }),
        {
          status: 200,
          headers: { 'content-type': 'application/json' },
        },
      ),
    );
    const client = new AgentHostClient({
      baseUrl: 'http://127.0.0.1:4321',
      token: 'host-secret-123456789012345678901234',
      fetcher,
    });

    await client.createExecution({
      executionId: '11111111-1111-4111-8111-111111111111',
      workspaceId: 'repo-main',
      title: 'Implement feature',
    });

    const request = fetcher.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(String(request.body))).toEqual({
      type: 'create_execution',
      executionId: '11111111-1111-4111-8111-111111111111',
      workspaceId: 'repo-main',
      title: 'Implement feature',
    });
  });

  it('includes a model switch when sending a follow-up message', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ messageId: 'msg_1' }), { status: 200 }));
    const client = new AgentHostClient({
      baseUrl: 'http://127.0.0.1:4321',
      token: 'host-secret-123456789012345678901234',
      fetcher,
    });

    await client.sendMessage({
      workspaceId: 'repo-main',
      sessionId: 'ses_1',
      text: 'Continue',
      model: { providerId: 'openai', modelId: 'gpt-6' },
    });

    const request = fetcher.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(String(request.body))).toMatchObject({
      type: 'send_message',
      model: { providerId: 'openai', modelId: 'gpt-6' },
    });
  });

  it('queries pending provider approvals for an existing session', async () => {
    const result = { permissions: [], questions: [], status: 'idle' };
    const fetcher = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(result), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    const client = new AgentHostClient({
      baseUrl: 'http://127.0.0.1:4321',
      token: 'host-secret-123456789012345678901234',
      fetcher,
    });

    await expect(client.listPendingApprovals('workspace main', 'ses/1')).resolves.toEqual(result);
    expect(fetcher).toHaveBeenCalledWith(
      'http://127.0.0.1:4321/workspaces/workspace%20main/sessions/ses%2F1/approvals',
      expect.objectContaining({
        headers: { authorization: 'Bearer host-secret-123456789012345678901234' },
      }),
    );
  });

  it('surfaces Host errors with their HTTP status and safe error code', async () => {
    const client = new AgentHostClient({
      baseUrl: 'http://127.0.0.1:4321',
      token: 'host-secret-123456789012345678901234',
      fetcher: vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({ error: 'unsupported_capability', message: 'Not supported' }),
            { status: 501 },
          ),
        ),
    });

    await expect(client.listWorkspaces()).rejects.toMatchObject({
      status: 501,
      code: 'unsupported_capability',
    });
  });
});
