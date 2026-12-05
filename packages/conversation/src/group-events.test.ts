import type { ProviderEvent } from '@forgelane/agent-core';
import { describe, expect, it } from 'vitest';
import { groupProviderEvents } from './group-events';

function providerEvent(
  id: string,
  type: string,
  data: Record<string, unknown>,
  occurredAt: number,
): ProviderEvent {
  return {
    id,
    type,
    sessionId: 'provider-session-1',
    occurredAt,
    payload: { id, type, created: occurredAt, data },
  };
}

describe('groupProviderEvents', () => {
  it('groups text, reasoning, and tool events into one assistant turn', () => {
    const events = [
      providerEvent(
        'evt-1',
        'message.updated',
        {
          info: { id: 'msg-1', role: 'assistant' },
        },
        100,
      ),
      providerEvent(
        'evt-2',
        'message.part.updated',
        {
          part: { id: 'part-text', messageID: 'msg-1', type: 'text', text: 'Plan the change' },
        },
        101,
      ),
      providerEvent(
        'evt-3',
        'message.part.updated',
        {
          part: {
            id: 'part-reasoning',
            messageID: 'msg-1',
            type: 'reasoning',
            text: 'Check constraints',
          },
        },
        102,
      ),
      providerEvent(
        'evt-4',
        'message.part.updated',
        {
          part: {
            id: 'part-tool',
            messageID: 'msg-1',
            type: 'tool',
            tool: 'bash',
            state: { status: 'completed', input: { command: 'bun test' }, output: 'passed' },
          },
        },
        103,
      ),
    ];

    const turns = groupProviderEvents(events);

    expect(turns).toHaveLength(1);
    expect(turns[0]).toMatchObject({
      id: 'msg-1',
      role: 'assistant',
      status: 'streaming',
    });
    expect(turns[0]?.parts).toMatchObject([
      { id: 'part-text', type: 'text', content: 'Plan the change' },
      { id: 'part-reasoning', type: 'reasoning', content: 'Check constraints' },
      { id: 'part-tool', type: 'tool', toolName: 'bash', toolState: 'completed' },
    ]);
    expect(turns[0]?.rawEvents).toHaveLength(4);
  });

  it('deduplicates provider event IDs and applies out-of-order text deltas by provider time', () => {
    const later = providerEvent(
      'evt-3',
      'message.part.delta',
      {
        messageID: 'msg-2',
        partID: 'part-1',
        field: 'text',
        delta: ' world',
      },
      202,
    );
    const earlier = providerEvent(
      'evt-2',
      'message.part.delta',
      {
        messageID: 'msg-2',
        partID: 'part-1',
        field: 'text',
        delta: 'hello',
      },
      201,
    );

    const turns = groupProviderEvents([later, earlier, earlier]);

    expect(turns).toHaveLength(1);
    expect(turns[0]?.parts).toMatchObject([{ id: 'part-1', type: 'text', content: 'hello world' }]);
    expect(turns[0]?.rawEvents.map((event) => event.id)).toEqual(['evt-2', 'evt-3']);
  });

  it('marks active assistant turns complete when the session becomes idle', () => {
    const turns = groupProviderEvents([
      providerEvent(
        'evt-1',
        'message.updated',
        {
          info: { id: 'msg-3', role: 'assistant' },
        },
        300,
      ),
      providerEvent(
        'evt-2',
        'message.part.updated',
        {
          part: { id: 'part-1', messageID: 'msg-3', type: 'text', text: 'Done' },
        },
        301,
      ),
      providerEvent('evt-3', 'session.idle', { sessionID: 'provider-session-1' }, 302),
    ]);

    expect(turns[0]?.status).toBe('completed');
  });

  it('retains unknown provider events rather than dropping their payloads', () => {
    const unknown = providerEvent(
      'evt-9',
      'future.event.type',
      {
        sessionID: 'provider-session-1',
        custom: { value: 42 },
      },
      400,
    );

    const turns = groupProviderEvents([unknown]);

    expect(turns[0]?.rawEvents).toEqual([unknown]);
    expect(turns[0]?.parts).toMatchObject([{ type: 'other', rawEvents: [unknown] }]);
  });

  it('groups multiple provider assistant messages under the same user turn', () => {
    const turns = groupProviderEvents([
      providerEvent(
        'evt-1',
        'message.updated',
        {
          info: { id: 'assistant-1', parentID: 'user-1', role: 'assistant' },
        },
        500,
      ),
      providerEvent(
        'evt-2',
        'message.part.updated',
        {
          part: {
            id: 'part-1',
            messageID: 'assistant-1',
            type: 'text',
            text: 'I will inspect the code.',
          },
        },
        501,
      ),
      providerEvent(
        'evt-3',
        'message.updated',
        {
          info: { id: 'assistant-2', parentID: 'user-1', role: 'assistant' },
        },
        502,
      ),
      providerEvent(
        'evt-4',
        'message.part.updated',
        {
          part: {
            id: 'part-2',
            messageID: 'assistant-2',
            type: 'text',
            text: 'The implementation is complete.',
          },
        },
        503,
      ),
    ]);

    expect(turns).toHaveLength(1);
    expect(turns[0]?.id).toBe('assistant-turn:user-1');
    expect(turns[0]?.parts.map((part) => part.content)).toEqual([
      'I will inspect the code.',
      'The implementation is complete.',
    ]);
  });
});
