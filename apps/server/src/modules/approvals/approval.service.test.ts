import { describe, expect, it, vi } from 'vitest';
import { ApprovalService } from './approval.service';

const approval = {
  id: '55555555-5555-4555-8555-555555555555',
  sessionId: '44444444-4444-4444-8444-444444444444',
  providerRequestId: 'permission-1',
  kind: 'permission' as const,
  title: 'bash',
  payload: {},
  status: 'pending' as const,
  resolution: null,
  createdAt: new Date('2026-12-05T10:00:00.000Z'),
  resolvedAt: null,
};

function setup(
  kind: 'permission' | 'decision' = 'permission',
  status: 'pending' | 'approved' = 'pending',
) {
  const record = { ...approval, kind, status };
  const dependencies = {
    approvals: {
      listPending: vi.fn().mockResolvedValue([]),
      listPendingBySession: vi.fn().mockResolvedValue([record]),
      getById: vi.fn().mockResolvedValue(record),
      upsertPending: vi.fn().mockResolvedValue(record),
      resolveByProviderRequestId: vi.fn().mockResolvedValue(undefined),
      resolve: vi.fn().mockImplementation(async (_id, input) => ({
        ...record,
        status: input.status,
        resolution: input.resolution,
      })),
    },
    activeSessions: { listActiveSessions: vi.fn().mockResolvedValue([]) },
    executionLifecycle: { finish: vi.fn().mockResolvedValue({ execution: {}, task: {} }) },
    sessions: {
      getById: vi.fn().mockResolvedValue({ ...approval, providerSessionId: 'opencode-session' }),
    },
    executions: { getSessionContext: vi.fn().mockResolvedValue({ workspaceId: 'workspace-main' }) },
    host: {
      resolveApproval: vi.fn().mockResolvedValue(undefined),
      listPendingApprovals: vi
        .fn()
        .mockResolvedValue({ permissions: [], questions: [], status: 'running' }),
    },
  };
  return { dependencies, service: new ApprovalService(dependencies as never) };
}

describe('ApprovalService', () => {
  it('resolves a permission with the provider-native decision and persists the result', async () => {
    const { dependencies, service } = setup();
    const result = await service.resolve(approval.id, { kind: 'permission', decision: 'always' });
    expect(dependencies.host.resolveApproval).toHaveBeenCalledWith({
      workspaceId: 'workspace-main',
      sessionId: 'opencode-session',
      kind: 'permission',
      requestId: 'permission-1',
      decision: 'always',
    });
    expect(dependencies.approvals.resolve).toHaveBeenCalledWith(approval.id, {
      status: 'approved',
      resolution: { kind: 'permission', decision: 'always' },
    });
    expect(result.alreadyResolved).toBe(false);
  });

  it('maps decision answers to the provider-native question response', async () => {
    const { dependencies, service } = setup('decision');
    const answer = { approach: 'safe', includeTests: true };
    await service.resolve(approval.id, { kind: 'decision', answer });
    expect(dependencies.host.resolveApproval).toHaveBeenCalledWith({
      workspaceId: 'workspace-main',
      sessionId: 'opencode-session',
      kind: 'question',
      requestId: 'permission-1',
      answer,
    });
    expect(dependencies.approvals.resolve).toHaveBeenCalledWith(approval.id, {
      status: 'answered',
      resolution: { kind: 'decision', answer },
    });
  });

  it('does not call the provider again for an already-resolved request', async () => {
    const { dependencies, service } = setup('permission', 'approved');
    const result = await service.resolve(approval.id, { kind: 'permission', decision: 'once' });
    expect(result.alreadyResolved).toBe(true);
    expect(dependencies.host.resolveApproval).not.toHaveBeenCalled();
  });

  it('reconciles a pending provider-native form into the durable inbox', async () => {
    const { dependencies, service } = setup('decision');
    dependencies.activeSessions.listActiveSessions.mockResolvedValue([
      {
        sessionId: approval.sessionId,
        executionId: '33333333-3333-4333-8333-333333333333',
        provider: 'opencode',
        providerSessionId: 'opencode-session',
        title: 'Decision session',
        workspaceId: 'workspace-main',
      },
    ]);
    dependencies.host.listPendingApprovals.mockResolvedValue({
      permissions: [],
      questions: [
        {
          id: 'form-native-1',
          sessionId: 'opencode-session',
          title: 'Choose an approach',
          fields: [{ key: 'choice', type: 'string' }],
          status: 'pending',
        },
      ],
      status: 'running',
    });
    dependencies.approvals.listPendingBySession.mockResolvedValue([]);

    await service.listPending();

    expect(dependencies.host.listPendingApprovals).toHaveBeenCalledWith(
      'workspace-main',
      'opencode-session',
    );
    expect(dependencies.approvals.upsertPending).toHaveBeenCalledWith({
      sessionId: approval.sessionId,
      providerRequestId: 'form-native-1',
      kind: 'decision',
      title: 'Choose an approach',
      payload: {
        data: {
          form: {
            id: 'form-native-1',
            sessionID: 'opencode-session',
            title: 'Choose an approach',
            fields: [{ key: 'choice', type: 'string' }],
          },
        },
      },
    });
  });

  it('marks stored approvals stale only after a successful provider reconciliation', async () => {
    const { dependencies, service } = setup();
    dependencies.activeSessions.listActiveSessions.mockResolvedValue([
      {
        sessionId: approval.sessionId,
        executionId: '33333333-3333-4333-8333-333333333333',
        provider: 'opencode',
        providerSessionId: 'opencode-session',
        title: 'Permission session',
        workspaceId: 'workspace-main',
      },
    ]);
    dependencies.host.listPendingApprovals.mockResolvedValue({
      permissions: [],
      questions: [],
      status: 'running',
    });
    dependencies.approvals.listPendingBySession.mockResolvedValue([approval]);

    await service.listPending();

    expect(dependencies.approvals.resolveByProviderRequestId).toHaveBeenCalledWith({
      sessionId: approval.sessionId,
      providerRequestId: 'permission-1',
      status: 'stale',
      resolution: { reason: 'not_pending_in_provider' },
    });
  });

  it('recovers an idle provider execution into Review when terminal events were missed', async () => {
    const { dependencies, service } = setup();
    dependencies.activeSessions.listActiveSessions.mockResolvedValue([
      {
        sessionId: approval.sessionId,
        executionId: '33333333-3333-4333-8333-333333333333',
        provider: 'opencode',
        providerSessionId: 'opencode-session',
        title: 'Completed session',
        workspaceId: 'workspace-main',
      },
    ]);
    dependencies.host.listPendingApprovals.mockResolvedValue({
      permissions: [],
      questions: [],
      status: 'idle',
    });
    dependencies.approvals.listPendingBySession.mockResolvedValue([]);

    await service.listPending();

    expect(dependencies.executionLifecycle.finish).toHaveBeenCalledWith(
      '33333333-3333-4333-8333-333333333333',
      'completed',
    );
  });
});
