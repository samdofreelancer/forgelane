import type { StoredEvent } from '@forgelane/database';

export type EventListener = (event: StoredEvent) => void;

export interface EventBus {
  subscribe(sessionId: string, listener: EventListener): () => void;
  publish(event: StoredEvent): void;
}

export class InMemoryEventBus implements EventBus {
  private readonly listeners = new Map<string, Set<EventListener>>();

  subscribe(sessionId: string, listener: EventListener): () => void {
    const sessionListeners = this.listeners.get(sessionId) ?? new Set<EventListener>();
    sessionListeners.add(listener);
    this.listeners.set(sessionId, sessionListeners);

    return () => {
      sessionListeners.delete(listener);
      if (sessionListeners.size === 0) this.listeners.delete(sessionId);
    };
  }

  publish(event: StoredEvent): void {
    for (const listener of this.listeners.get(event.sessionId) ?? []) {
      listener(event);
    }
  }
}
