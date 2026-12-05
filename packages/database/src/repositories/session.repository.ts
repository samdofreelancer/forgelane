import { and, eq } from 'drizzle-orm';
import type { Database } from '../client';
import { agentSessions } from '../schema';

export type SessionRecord = typeof agentSessions.$inferSelect;

export class SessionRepository {
  constructor(private readonly db: Database) {}

  async getById(id: string): Promise<SessionRecord | null> {
    const [session] = await this.db
      .select()
      .from(agentSessions)
      .where(eq(agentSessions.id, id))
      .limit(1);
    return session ?? null;
  }

  async getByExecutionId(executionId: string): Promise<SessionRecord | null> {
    const [session] = await this.db
      .select()
      .from(agentSessions)
      .where(eq(agentSessions.executionId, executionId))
      .limit(1);
    return session ?? null;
  }

  async getByProviderSessionId(
    provider: string,
    providerSessionId: string,
  ): Promise<SessionRecord | null> {
    const [session] = await this.db
      .select()
      .from(agentSessions)
      .where(
        and(
          eq(agentSessions.provider, provider),
          eq(agentSessions.providerSessionId, providerSessionId),
        ),
      )
      .limit(1);
    return session ?? null;
  }
}
