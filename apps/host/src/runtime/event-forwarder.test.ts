import type { AgentProvider, ProviderEvent } from '@forgelane/agent-core';
import { describe, expect, it, vi } from 'vitest';
import { HttpHostEventSink, ProviderEventForwarder } from './event-forwarder';

describe('HttpHostEventSink', () => {
  it('posts normalized provider events to the Server with the Host secret', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(null, { status: 202 }));
    const sink = new HttpHostEventSink({
      serverUrl: 'http://127.0.0.1:3001/',
      hostToken: 'host-secret-123456789012345678901234',
      fetcher,
    });
    const event = {
      type: 'provider.event',
      provider: 'opencode',
      providerEventId: 'evt_1',
      sessionId: 'ses_1',
      eventType: 'message.updated',
      payload: { id: 'evt_1' },
      occurredAt: 100,
    } as const;

    await sink.publish(event);

    expect(fetcher).toHaveBeenCalledWith(
      'http://127.0.0.1:3001/api/host/events',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          authorization: 'Bearer host-secret-123456789012345678901234',
        }),
        body: JSON.stringify(event),
      }),
    );
  });

  it('surfaces non-success responses for retry or operator diagnosis', async () => {
    const sink = new HttpHostEventSink({
      serverUrl: 'http://127.0.0.1:3001',
      hostToken: 'host-secret-123456789012345678901234',
      fetcher: vi.fn().mockResolvedValue(new Response(null, { status: 503 })),
    });
    await expect(
      sink.publish({
        type: 'host.error',
        code: 'provider_error',
        message: 'Failed',
        occurredAt: 100,
      }),
    ).rejects.toThrow(/503/);
  });
});

describe('ProviderEventForwarder', () => {
  it('forwards every provider event and preserves the original payload', async () => {
    const events: ProviderEvent[] = [
      {
        id: 'evt_1',
        type: 'future.event',
        sessionId: 'ses_1',
        occurredAt: 123,
        payload: { future: true },
      },
    ];
    async function* stream() {
      yield* events;
    }
    const provider = {
      id: 'opencode',
      subscribeEvents: vi.fn(() => stream()),
    } as unknown as AgentProvider;
    let forwarder: ProviderEventForwarder;
    const sink = {
      publish: vi.fn().mockImplementation(async () => forwarder.stop()),
    };
    forwarder = new ProviderEventForwarder(provider, sink);

    await forwarder.run();

    expect(sink.publish).toHaveBeenCalledWith({
      type: 'provider.event',
      provider: 'opencode',
      providerEventId: 'evt_1',
      sessionId: 'ses_1',
      eventType: 'future.event',
      payload: { future: true },
      occurredAt: 123,
    });
  });

  it('retries transient delivery failures without dropping the current event', async () => {
    async function* stream() {
      yield { id: 'evt_2', type: 'message.updated', payload: { id: 'evt_2' } };
    }
    const provider = {
      id: 'opencode',
      subscribeEvents: vi.fn(() => stream()),
    } as unknown as AgentProvider;
    let forwarder: ProviderEventForwarder;
    const sink = {
      publish: vi
        .fn()
        .mockRejectedValueOnce(new Error('server unavailable'))
        .mockImplementationOnce(async () => forwarder.stop()),
    };
    forwarder = new ProviderEventForwarder(provider, sink, { retryDelayMs: 1 });

    await forwarder.run();

    expect(sink.publish).toHaveBeenCalledTimes(2);
  });

  it('reconnects after the provider event stream disconnects', async () => {
    let subscriptions = 0;
    async function* firstStream() {
      yield { id: 'evt_before_disconnect', type: 'message.updated', payload: { id: 'before' } };
      throw new Error('event stream disconnected');
    }
    async function* secondStream() {
      yield { id: 'evt_after_reconnect', type: 'message.updated', payload: { id: 'after' } };
    }
    const provider = {
      id: 'opencode',
      subscribeEvents: vi.fn(() => {
        subscriptions += 1;
        return subscriptions === 1 ? firstStream() : secondStream();
      }),
    } as unknown as AgentProvider;
    let forwarder: ProviderEventForwarder;
    const sink = {
      publish: vi.fn().mockImplementation(async () => {
        if (sink.publish.mock.calls.length === 2) forwarder.stop();
      }),
    };
    forwarder = new ProviderEventForwarder(provider, sink, { retryDelayMs: 1 });

    await forwarder.run();

    expect(provider.subscribeEvents).toHaveBeenCalledTimes(2);
    expect(sink.publish).toHaveBeenCalledTimes(2);
  });
});
