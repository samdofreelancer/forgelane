import type { ProviderEvent } from '@forgelane/agent-core';

interface RawEvent {
  id?: unknown;
  type?: unknown;
  created?: unknown;
  data?: unknown;
}
interface RawEventData {
  sessionID?: unknown;
  sessionId?: unknown;
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

export function mapOpenCodeEvent(input: unknown): ProviderEvent {
  const event = record(input) as RawEvent;
  const data = record(event.data) as RawEventData;
  const form = record(Reflect.get(data, 'form'));
  const id = typeof event.id === 'string' ? event.id : undefined;
  const sessionId =
    typeof data.sessionID === 'string'
      ? data.sessionID
      : typeof data.sessionId === 'string'
        ? data.sessionId
        : typeof Reflect.get(form, 'sessionID') === 'string'
          ? (Reflect.get(form, 'sessionID') as string)
          : typeof Reflect.get(form, 'sessionId') === 'string'
            ? (Reflect.get(form, 'sessionId') as string)
            : undefined;
  const occurredAt = typeof event.created === 'number' ? event.created : undefined;

  return {
    ...(id ? { id } : {}),
    type: typeof event.type === 'string' ? event.type : 'unknown',
    ...(sessionId ? { sessionId } : {}),
    ...(occurredAt !== undefined ? { occurredAt } : {}),
    payload: input,
  };
}
