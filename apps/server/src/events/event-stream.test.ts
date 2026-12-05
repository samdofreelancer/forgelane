import type { StoredEvent } from '@forgelane/database';
import { describe, expect, it, vi } from 'vitest';
import { InMemoryEventBus } from './event-bus';
import { EventStreamService } from './event-stream';

function event(id: number, providerEventId: string): StoredEvent {
  return {
    id,
    sessionId: '11111111-1111-4111-8111-111111111111',
    provider: 'opencode',
    providerEventId,
    eventType: 'message.updated',
    payload: { providerEventId },
    createdAt: new Date('2026-12-05T00:00:00.000Z'),
  };
}

describe('replayable event stream', () => {
  it('replays persisted events before live events and deduplicates a replay/live race', async () => {
    const bus = new InMemoryEventBus();
    const persisted = [event(1, 'event-1'), event(2, 'event-2')];
    let publishedDuringReplay = false;
    const listAfter = vi.fn(async (_sessionId: string, cursor: number) => {
      if (!publishedDuringReplay) {
        publishedDuringReplay = true;
        const secondEvent = persisted.at(1);
        if (secondEvent) bus.publish(secondEvent);
      }
      return persisted.filter((item) => item.id > cursor);
    });
    const stream = new EventStreamService({ listAfter }, bus);
    const received: number[] = [];

    const unsubscribe = await stream.attach('11111111-1111-4111-8111-111111111111', 0, (item) =>
      received.push(item.id),
    );
    persisted.push(event(3, 'event-3'));
    bus.publish(event(3, 'event-3'));
    await vi.waitFor(() => expect(received).toEqual([1, 2, 3]));

    expect(received).toEqual([1, 2, 3]);
    unsubscribe();
  });

  it('honors the supplied durable cursor', async () => {
    const bus = new InMemoryEventBus();
    const listAfter = vi.fn(async (_sessionId: string, cursor: number) =>
      [event(1, 'event-1'), event(2, 'event-2'), event(3, 'event-3')].filter(
        (item) => item.id > cursor,
      ),
    );
    const stream = new EventStreamService({ listAfter }, bus);
    const received: number[] = [];

    const unsubscribe = await stream.attach('11111111-1111-4111-8111-111111111111', 1, (item) =>
      received.push(item.id),
    );

    expect(received).toEqual([2, 3]);
    unsubscribe();
  });
});
