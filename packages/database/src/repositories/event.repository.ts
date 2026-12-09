import { and, asc, eq, gt } from 'drizzle-orm';
import type { Database } from '../client';
import { events } from '../schema';

export interface AppendProviderEventInput {
  sessionId: string;
  provider: string;
  providerEventId: string;
  eventType: string;
  payload: unknown;
  createdAt?: Date;
}

export type StoredEvent = typeof events.$inferSelect;

export class EventRepository {
  constructor(private readonly db: Database) {}

  async append(
    input: AppendProviderEventInput,
  ): Promise<{ inserted: boolean; event: StoredEvent }> {
    const [inserted] = await this.db
      .insert(events)
      .values(input)
      .onConflictDoNothing({
        target: [events.provider, events.providerEventId],
      })
      .returning();

    if (inserted) return { inserted: true, event: inserted };

    const [existing] = await this.db
      .select()
      .from(events)
      .where(
        and(eq(events.provider, input.provider), eq(events.providerEventId, input.providerEventId)),
      )
      .limit(1);

    if (!existing) throw new Error('Provider event conflict could not be resolved');
    return { inserted: false, event: existing };
  }

  async listAfter(sessionId: string, cursor: number, limit = 100): Promise<StoredEvent[]> {
    return this.db
      .select()
      .from(events)
      .where(and(eq(events.sessionId, sessionId), gt(events.id, cursor)))
      .orderBy(asc(events.id))
      .limit(limit);
  }
}
