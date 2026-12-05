import type { AgentProvider, ProviderEvent } from '@forgelane/agent-core';
import type { HostEvent } from '@forgelane/contracts';

export interface HostEventSink {
  publish(event: HostEvent): Promise<void>;
}

export class HostEventDeliveryError extends Error {
  constructor(
    readonly status: number,
    details?: string,
  ) {
    super(
      `ForgeLane Server rejected a Host event with HTTP ${status}${details ? `: ${details}` : ''}`,
    );
    this.name = 'HostEventDeliveryError';
  }
}

export interface HttpHostEventSinkOptions {
  serverUrl: string;
  hostToken: string;
  fetcher?: typeof fetch;
}

export class HttpHostEventSink implements HostEventSink {
  private readonly fetcher: typeof fetch;
  private readonly endpoint: string;

  constructor(options: HttpHostEventSinkOptions) {
    this.fetcher = options.fetcher ?? fetch;
    this.endpoint = `${options.serverUrl.replace(/\/+$/, '')}/api/host/events`;
    this.hostToken = options.hostToken;
  }

  private readonly hostToken: string;

  async publish(event: HostEvent): Promise<void> {
    const response = await this.fetcher(this.endpoint, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.hostToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      const details = (await response.text()).slice(0, 1000);
      throw new HostEventDeliveryError(response.status, details);
    }
  }
}

export interface ProviderEventForwarderOptions {
  retryDelayMs?: number;
}

function delay(milliseconds: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, milliseconds);
    signal.addEventListener('abort', finish, { once: true });
  });
}

function toHostEvent(provider: string, event: ProviderEvent): HostEvent {
  return {
    type: 'provider.event',
    provider,
    ...(event.id ? { providerEventId: event.id } : {}),
    ...(event.sessionId ? { sessionId: event.sessionId } : {}),
    eventType: event.type,
    payload: event.payload,
    occurredAt: event.occurredAt ?? Math.floor(Date.now() / 1000),
  };
}

export class ProviderEventForwarder {
  private readonly controller = new AbortController();

  constructor(
    private readonly provider: AgentProvider,
    private readonly sink: HostEventSink,
    private readonly options: ProviderEventForwarderOptions = {},
  ) {}

  async run(): Promise<void> {
    let reconnectAttempt = 0;
    while (!this.controller.signal.aborted) {
      try {
        for await (const event of this.provider.subscribeEvents({
          signal: this.controller.signal,
        })) {
          await this.publishWithRetry(toHostEvent(this.provider.id, event));
        }
      } catch (error) {
        if (this.controller.signal.aborted) break;
        if (
          error instanceof HostEventDeliveryError &&
          error.status >= 400 &&
          error.status < 500 &&
          error.status !== 409
        ) {
          throw error;
        }
      }

      if (this.controller.signal.aborted) break;
      const base = this.options.retryDelayMs ?? 500;
      const backoff = Math.min(base * 2 ** reconnectAttempt, 15_000);
      reconnectAttempt += 1;
      await delay(backoff, this.controller.signal);
    }
  }

  stop(): void {
    this.controller.abort();
  }

  private async publishWithRetry(event: HostEvent): Promise<void> {
    let attempt = 0;
    while (!this.controller.signal.aborted) {
      try {
        await this.sink.publish(event);
        return;
      } catch (error) {
        if (
          error instanceof HostEventDeliveryError &&
          error.status >= 400 &&
          error.status < 500 &&
          error.status !== 409
        ) {
          throw error;
        }
        const base = this.options.retryDelayMs ?? 500;
        const backoff = Math.min(base * 2 ** attempt, 15_000);
        attempt += 1;
        await delay(backoff, this.controller.signal);
      }
    }
  }
}
