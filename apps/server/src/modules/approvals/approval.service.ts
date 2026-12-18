import type {
  ApprovalRepository,
  ExecutionRepository,
  SessionRepository,
} from '@forgelane/database';
import type { AgentHostClient } from '../../host/agent-host-client';
import type { ExecutionService } from '../executions/execution.service';

export class ApprovalServiceError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApprovalServiceError';
  }
}

export type ApprovalResolution =
  | { kind: 'permission'; decision: 'once' | 'always' | 'reject'; message?: string | undefined }
  | { kind: 'decision'; answer: Record<string, string | number | boolean | string[]> };

export class ApprovalService {
  constructor(
    private readonly dependencies: {
      approvals: Pick<
        ApprovalRepository,
        | 'listPending'
        | 'listPendingBySession'
        | 'getById'
        | 'resolve'
        | 'upsertPending'
        | 'resolveByProviderRequestId'
      >;
      sessions: Pick<SessionRepository, 'getById'>;
      activeSessions: Pick<ExecutionRepository, 'listActiveSessions'>;
      executions: Pick<ExecutionService, 'getSessionContext'>;
      executionLifecycle: Pick<ExecutionRepository, 'finish'>;
      host: Pick<AgentHostClient, 'resolveApproval' | 'listPendingApprovals'>;
    },
  ) {}

  async listPending() {
    await this.reconcileActiveSessions();
    const rows = await this.dependencies.approvals.listPending();
    return rows.map(({ approval, sessionTitle }) => ({
      id: approval.id,
      sessionId: approval.sessionId,
      sessionTitle,
      kind: approval.kind,
      title: approval.title,
      payload: approval.payload,
      createdAt: approval.createdAt,
    }));
  }

  async listPendingBySession(sessionId: string) {
    await this.reconcileActiveSessions(sessionId);
    return this.dependencies.approvals.listPendingBySession(sessionId);
  }

  private async reconcileActiveSessions(onlySessionId?: string): Promise<void> {
    const sessions = await this.dependencies.activeSessions.listActiveSessions();
    for (const session of sessions) {
      if (onlySessionId && session.sessionId !== onlySessionId) continue;
      if (!session.workspaceId) continue;

      let pending: Awaited<ReturnType<AgentHostClient['listPendingApprovals']>>;
      try {
        pending = await this.dependencies.host.listPendingApprovals(
          session.workspaceId,
          session.providerSessionId,
        );
      } catch {
        // A disconnected Host must not make valid pending approvals appear stale.
        continue;
      }

      const live = new Map<
        string,
        { kind: 'permission' | 'decision'; title: string; payload: unknown }
      >();
      for (const permission of pending.permissions) {
        live.set(permission.id, {
          kind: 'permission',
          title: permission.action,
          payload: {
            data: {
              id: permission.id,
              sessionID: permission.sessionId,
              action: permission.action,
              resources: permission.resources,
              ...(permission.message ? { message: permission.message } : {}),
            },
          },
        });
      }
      for (const question of pending.questions) {
        live.set(question.id, {
          kind: 'decision',
          title: question.title,
          payload: {
            data: {
              form: {
                id: question.id,
                sessionID: question.sessionId,
                title: question.title,
                fields: question.fields,
              },
            },
          },
        });
      }

      for (const [providerRequestId, item] of live) {
        await this.dependencies.approvals.upsertPending({
          sessionId: session.sessionId,
          providerRequestId,
          kind: item.kind,
          title: item.title,
          payload: item.payload,
        });
      }

      const stored = await this.dependencies.approvals.listPendingBySession(session.sessionId);
      for (const approval of stored) {
        if (live.has(approval.providerRequestId)) continue;
        await this.dependencies.approvals.resolveByProviderRequestId({
          sessionId: session.sessionId,
          providerRequestId: approval.providerRequestId,
          status: 'stale',
          resolution: { reason: 'not_pending_in_provider' },
        });
      }

      if (live.size === 0 && pending.status === 'idle') {
        await this.dependencies.executionLifecycle.finish(session.executionId, 'completed');
      }
    }
  }

  async resolve(approvalId: string, resolution: ApprovalResolution) {
    const approval = await this.dependencies.approvals.getById(approvalId);
    if (!approval) throw new ApprovalServiceError(404, 'approval_not_found', 'Approval not found');
    if (approval.status !== 'pending') return { approval, alreadyResolved: true };
    if ((approval.kind === 'permission') !== (resolution.kind === 'permission')) {
      throw new ApprovalServiceError(
        409,
        'approval_kind_mismatch',
        'Resolution does not match request kind',
      );
    }

    const session = await this.dependencies.sessions.getById(approval.sessionId);
    if (!session) throw new ApprovalServiceError(404, 'session_not_found', 'Session not found');
    const context = await this.dependencies.executions.getSessionContext(session.id);

    if (resolution.kind === 'permission') {
      await this.dependencies.host.resolveApproval({
        workspaceId: context.workspaceId,
        sessionId: session.providerSessionId,
        kind: 'permission',
        requestId: approval.providerRequestId,
        decision: resolution.decision,
        ...(resolution.message ? { message: resolution.message } : {}),
      });
      const status = resolution.decision === 'reject' ? 'denied' : 'approved';
      const saved = await this.dependencies.approvals.resolve(approval.id, { status, resolution });
      return { approval: saved, alreadyResolved: false };
    }

    await this.dependencies.host.resolveApproval({
      workspaceId: context.workspaceId,
      sessionId: session.providerSessionId,
      kind: 'question',
      requestId: approval.providerRequestId,
      answer: resolution.answer,
    });
    const saved = await this.dependencies.approvals.resolve(approval.id, {
      status: 'answered',
      resolution,
    });
    return { approval: saved, alreadyResolved: false };
  }
}
