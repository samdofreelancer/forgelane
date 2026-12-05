import { and, asc, eq } from 'drizzle-orm';
import type { Database } from '../client';
import { agentSessions, approvals } from '../schema';

export type ApprovalKind = 'permission' | 'decision';
export type ApprovalStatus = 'pending' | 'approved' | 'denied' | 'answered' | 'stale';
export type ApprovalRequest = typeof approvals.$inferSelect;

export interface UpsertPendingApprovalInput {
  sessionId: string;
  providerRequestId: string;
  kind: ApprovalKind;
  title: string;
  payload: unknown;
}

export interface ResolveApprovalInput {
  status: Exclude<ApprovalStatus, 'pending' | 'stale'>;
  resolution: unknown;
}

export interface ResolveProviderApprovalInput {
  sessionId: string;
  providerRequestId: string;
  status: Exclude<ApprovalStatus, 'pending'>;
  resolution: unknown;
}

export class ApprovalRepository {
  constructor(private readonly db: Database) {}

  async upsertPending(input: UpsertPendingApprovalInput): Promise<ApprovalRequest> {
    const [inserted] = await this.db
      .insert(approvals)
      .values(input)
      .onConflictDoNothing({
        target: [approvals.sessionId, approvals.providerRequestId],
      })
      .returning();

    if (inserted) return inserted;

    const [existing] = await this.db
      .select()
      .from(approvals)
      .where(
        and(
          eq(approvals.sessionId, input.sessionId),
          eq(approvals.providerRequestId, input.providerRequestId),
        ),
      )
      .limit(1);

    if (!existing) throw new Error('Approval conflict could not be resolved');
    return existing;
  }

  async listPending() {
    return this.db
      .select({
        approval: approvals,
        sessionTitle: agentSessions.title,
      })
      .from(approvals)
      .innerJoin(agentSessions, eq(approvals.sessionId, agentSessions.id))
      .where(eq(approvals.status, 'pending'))
      .orderBy(asc(approvals.createdAt), asc(approvals.id));
  }

  async listPendingBySession(sessionId: string): Promise<ApprovalRequest[]> {
    return this.db
      .select()
      .from(approvals)
      .where(and(eq(approvals.sessionId, sessionId), eq(approvals.status, 'pending')))
      .orderBy(asc(approvals.createdAt), asc(approvals.id));
  }

  async getById(id: string): Promise<ApprovalRequest | null> {
    const [approval] = await this.db.select().from(approvals).where(eq(approvals.id, id)).limit(1);
    return approval ?? null;
  }

  async markStaleForSession(sessionId: string): Promise<void> {
    await this.db
      .update(approvals)
      .set({ status: 'stale', resolvedAt: new Date() })
      .where(and(eq(approvals.sessionId, sessionId), eq(approvals.status, 'pending')));
  }

  async resolveByProviderRequestId(input: ResolveProviderApprovalInput): Promise<void> {
    await this.db
      .update(approvals)
      .set({
        status: input.status,
        resolution: input.resolution,
        resolvedAt: new Date(),
      })
      .where(
        and(
          eq(approvals.sessionId, input.sessionId),
          eq(approvals.providerRequestId, input.providerRequestId),
          eq(approvals.status, 'pending'),
        ),
      );
  }

  async resolve(id: string, input: ResolveApprovalInput): Promise<ApprovalRequest> {
    const [updated] = await this.db
      .update(approvals)
      .set({
        status: input.status,
        resolution: input.resolution,
        resolvedAt: new Date(),
      })
      .where(and(eq(approvals.id, id), eq(approvals.status, 'pending')))
      .returning();

    if (updated) return updated;

    const [existing] = await this.db.select().from(approvals).where(eq(approvals.id, id)).limit(1);
    if (!existing) throw new Error('Approval not found');
    return existing;
  }
}
