import type { AgentProvider } from '@forgelane/agent-core';
import { describe, expect, it, vi } from 'vitest';
import { ExecutionManager } from './execution-manager';

const provider = {
  id: 'opencode',
  capabilities: { modelSelection: true, permissionApproval: true, structuredQuestions: true },
  health: vi.fn(),
  createSession: vi.fn().mockResolvedValue({ id: 'ses_1', title: 'Feature', directory: 'D:/repo' }),
  resumeSession: vi.fn().mockResolvedValue({ id: 'ses_1', title: 'Feature', directory: 'D:/repo' }),
  sendMessage: vi.fn().mockResolvedValue({ messageId: 'msg_1' }),
  switchModel: vi.fn().mockResolvedValue(undefined),
  stopSession: vi.fn().mockResolvedValue({ stopped: true }),
  getSessionStatus: vi.fn().mockResolvedValue('running'),
  listMessages: vi.fn(),
  listModels: vi.fn(),
  listPermissions: vi.fn(),
  replyPermission: vi.fn().mockResolvedValue(undefined),
  listQuestions: vi.fn(),
  replyQuestion: vi.fn().mockResolvedValue(undefined),
  cancelQuestion: vi.fn(),
  subscribeEvents: vi.fn(),
  close: vi.fn(),
} as unknown as AgentProvider;

describe('ExecutionManager', () => {
  it('creates one provider session before the server queues its initial prompt', async () => {
    const manager = new ExecutionManager(provider);
    await expect(
      manager.execute(
        {
          type: 'create_execution',
          executionId: '11111111-1111-4111-8111-111111111111',
          workspaceId: 'repo',
          title: 'Implement feature',
          model: { providerId: 'openai', modelId: 'gpt-6' },
        },
        'D:/repo',
      ),
    ).resolves.toEqual({
      executionId: '11111111-1111-4111-8111-111111111111',
      sessionId: 'ses_1',
    });
    expect(provider.createSession).toHaveBeenCalledWith({
      directory: 'D:/repo',
      title: 'Implement feature',
      model: { providerId: 'openai', modelId: 'gpt-6' },
    });
    expect(provider.sendMessage).not.toHaveBeenCalled();
  });

  it('routes permission decisions and structured question answers to native provider APIs', async () => {
    const manager = new ExecutionManager(provider);
    await manager.execute(
      {
        type: 'resolve_approval',
        kind: 'permission',
        workspaceId: 'repo',
        sessionId: 'ses_1',
        requestId: 'perm_1',
        decision: 'once',
      },
      'D:/repo',
    );
    await manager.execute(
      {
        type: 'resolve_approval',
        kind: 'question',
        workspaceId: 'repo',
        sessionId: 'ses_1',
        requestId: 'form_1',
        answer: { approach: 'safe' },
      },
      'D:/repo',
    );

    expect(provider.replyPermission).toHaveBeenCalledWith({
      sessionId: 'ses_1',
      requestId: 'perm_1',
      decision: 'once',
    });
    expect(provider.replyQuestion).toHaveBeenCalledWith({
      sessionId: 'ses_1',
      formId: 'form_1',
      answer: { approach: 'safe' },
    });
  });

  it('rejects approval commands when a provider does not advertise that capability', async () => {
    vi.clearAllMocks();
    const limitedProvider = {
      ...provider,
      capabilities: { modelSelection: true, permissionApproval: true, structuredQuestions: false },
    } as unknown as AgentProvider;
    const manager = new ExecutionManager(limitedProvider);

    await expect(
      manager.execute(
        {
          type: 'resolve_approval',
          kind: 'question',
          workspaceId: 'repo',
          sessionId: 'ses_1',
          requestId: 'form_1',
          answer: { choice: 'yes' },
        },
        'D:/repo',
      ),
    ).rejects.toThrow(/does not support structured questions/i);
    expect(limitedProvider.replyQuestion).not.toHaveBeenCalled();
  });

  it('switches the provider model before sending a follow-up message', async () => {
    vi.clearAllMocks();
    const manager = new ExecutionManager(provider);
    await manager.execute(
      {
        type: 'send_message',
        workspaceId: 'repo',
        sessionId: 'ses_1',
        text: 'Continue with the selected model',
        model: { providerId: 'openai', modelId: 'gpt-6' },
      },
      'D:/repo',
    );

    expect(provider.switchModel).toHaveBeenCalledWith({
      sessionId: 'ses_1',
      model: { providerId: 'openai', modelId: 'gpt-6' },
    });
    expect(provider.sendMessage).toHaveBeenCalledWith({
      sessionId: 'ses_1',
      text: 'Continue with the selected model',
    });
  });

  it('lists provider-native pending permissions and structured questions with session status', async () => {
    vi.clearAllMocks();
    vi.mocked(provider.listPermissions).mockResolvedValue([
      { id: 'perm_1', sessionId: 'ses_1', action: 'bash', resources: ['echo ok'] },
    ]);
    vi.mocked(provider.listQuestions).mockResolvedValue([
      {
        id: 'form_1',
        sessionId: 'ses_1',
        title: 'Choose',
        fields: [{ key: 'choice', type: 'string' }],
        status: 'pending',
      },
      {
        id: 'form_2',
        sessionId: 'ses_1',
        title: 'Already answered',
        fields: [],
        status: 'answered',
      },
    ]);
    vi.mocked(provider.getSessionStatus).mockResolvedValue('running');
    const manager = new ExecutionManager(provider);

    await expect(manager.listPendingApprovals('ses_1')).resolves.toEqual({
      permissions: [{ id: 'perm_1', sessionId: 'ses_1', action: 'bash', resources: ['echo ok'] }],
      questions: [
        {
          id: 'form_1',
          sessionId: 'ses_1',
          title: 'Choose',
          fields: [{ key: 'choice', type: 'string' }],
          status: 'pending',
        },
      ],
      status: 'running',
    });
  });
});
