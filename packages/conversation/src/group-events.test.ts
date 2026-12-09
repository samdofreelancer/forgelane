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

  it('retains the provider model on the assistant response', () => {
    const turns = groupProviderEvents([
      providerEvent(
        'evt-model',
        'message.updated',
        {
          info: {
            id: 'assistant-model',
            role: 'assistant',
            model: { providerID: 'openai', modelID: 'gpt-6' },
          },
        },
        150,
      ),
      providerEvent(
        'evt-model-text',
        'message.part.updated',
        {
          part: { id: 'part-model-text', messageID: 'assistant-model', type: 'text', text: 'Done' },
        },
        151,
      ),
    ]);

    expect(turns[0]?.model).toBe('openai · gpt-6');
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

  it('groups consecutive assistant messages without parent IDs into one response turn', () => {
    const turns = groupProviderEvents([
      providerEvent('evt-user', 'message.updated', { info: { id: 'user-2', role: 'user' } }, 600),
      providerEvent(
        'evt-a1',
        'message.updated',
        { info: { id: 'assistant-a', role: 'assistant' } },
        601,
      ),
      providerEvent(
        'evt-a1-part',
        'message.part.updated',
        { part: { id: 'part-a', messageID: 'assistant-a', type: 'text', text: 'Inspecting…' } },
        602,
      ),
      providerEvent(
        'evt-a2',
        'message.updated',
        { info: { id: 'assistant-b', role: 'assistant' } },
        603,
      ),
      providerEvent(
        'evt-a2-part',
        'message.part.updated',
        { part: { id: 'part-b', messageID: 'assistant-b', type: 'text', text: 'Done.' } },
        604,
      ),
      providerEvent('evt-user-2', 'message.updated', { info: { id: 'user-3', role: 'user' } }, 605),
      providerEvent(
        'evt-a3',
        'message.updated',
        { info: { id: 'assistant-c', role: 'assistant' } },
        606,
      ),
    ]);

    expect(turns).toHaveLength(4);
    expect(turns[1]?.parts.map((part) => part.content)).toEqual(['Inspecting…', 'Done.']);
    expect(turns[3]?.id).toBe('assistant-c');
  });

  it('renders OpenCode 2.x inbox prompts and streamed assistant text as one completed response', () => {
    const events = [
      providerEvent(
        'evt-inbox',
        'session.inbox.enqueued',
        {
          inboxID: 'inbox-1',
          item: { type: 'user', payload: { text: 'Tìm hiểu opencode permission' } },
        },
        700,
      ),
      providerEvent('evt-step', 'session.step.started', { assistantMessageID: 'assistant-1' }, 701),
      providerEvent(
        'evt-text-start',
        'session.text.started',
        { assistantMessageID: 'assistant-1', ordinal: 0 },
        702,
      ),
      providerEvent(
        'evt-delta-1',
        'session.text.delta',
        { assistantMessageID: 'assistant-1', ordinal: 0, delta: 'OpenCode ' },
        703,
      ),
      providerEvent(
        'evt-delta-2',
        'session.text.delta',
        { assistantMessageID: 'assistant-1', ordinal: 0, delta: 'permissions' },
        704,
      ),
      providerEvent(
        'evt-text-end',
        'session.text.ended',
        { assistantMessageID: 'assistant-1', ordinal: 0, text: 'OpenCode permissions' },
        705,
      ),
      providerEvent('evt-execution-end', 'session.execution.succeeded', {}, 706),
    ];

    const turns = groupProviderEvents(events);

    expect(turns).toHaveLength(2);
    expect(turns[0]).toMatchObject({
      role: 'user',
      status: 'completed',
      parts: [{ type: 'text', content: 'Tìm hiểu opencode permission' }],
    });
    expect(turns[1]).toMatchObject({
      id: 'assistant-turn:inbox-1',
      role: 'assistant',
      status: 'completed',
      parts: [{ id: 'text:0', type: 'text', content: 'OpenCode permissions' }],
    });
  });
});
