import type { EventRepository, StoredEvent } from '@forgelane/database';
import type { EventBus } from './event-bus';

export class EventStreamService {
  constructor(
    private readonly events: Pick<EventRepository, 'listAfter'>,
    private readonly bus: EventBus,
    private readonly batchSize = 250,
  ) {}

  async attach(
    sessionId: string,
    cursor: number,
    onEvent: (event: StoredEvent) => void,
    onError?: (error: unknown) => void,
  ): Promise<() => void> {
    let lastSentId = cursor;
    let replaying = true;
    let draining = false;
    let drainRequested = false;

    const drain = async (): Promise<void> => {
      if (draining) {
        drainRequested = true;
        return;
      }

      draining = true;
      try {
        do {
          drainRequested = false;
          let page: StoredEvent[];
          do {
            page = await this.events.listAfter(sessionId, lastSentId, this.batchSize);
            for (const event of page) {
              if (event.id <= lastSentId) continue;
              onEvent(event);
              lastSentId = event.id;
            }
          } while (page.length === this.batchSize);
        } while (drainRequested);
      } catch (error) {
        onError?.(error);
      } finally {
        draining = false;
        if (drainRequested) void drain();
      }
    };

    const unsubscribe = this.bus.subscribe(sessionId, (event) => {
      if (event.sessionId !== sessionId) return;
      if (replaying) {
        drainRequested = true;
        return;
      }
      void drain();
    });

    try {
      await drain();
      replaying = false;
      if (drainRequested) void drain();
      return unsubscribe;
    } catch (error) {
      unsubscribe();
      throw error;
    }
  }
}
