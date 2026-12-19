import type { ProviderModel, ProviderPermission, ProviderQuestion } from '@forgelane/agent-core';
import {
  autoConnectPreferenceSchema,
  type HostCommand,
  type OpenCodeConnectionStatus,
  openCodeConnectionStatusSchema,
} from '@forgelane/contracts';

export interface HostWorkspace {
  workspaceId: string;
}

export class AgentHostError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'AgentHostError';
  }
}

export interface AgentHostClientOptions {
  baseUrl: string;
  token: string;
  fetcher?: typeof fetch;
  timeoutMs?: number;
}

export class AgentHostClient {
  private readonly fetcher: typeof fetch;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(private readonly options: AgentHostClientOptions) {
    if (options.token.length < 32)
      throw new Error('Agent Host token must contain at least 32 characters');
    this.fetcher = options.fetcher ?? fetch;
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  async listWorkspaces(): Promise<HostWorkspace[]> {
    return this.request<HostWorkspace[]>('/workspaces');
  }

  async getOpenCodeStatus(): Promise<OpenCodeConnectionStatus> {
    return openCodeConnectionStatusSchema.parse(
      await this.request<unknown>('/integrations/opencode'),
    );
  }

  async connectOpenCode(): Promise<OpenCodeConnectionStatus> {
    return openCodeConnectionStatusSchema.parse(
      await this.request<unknown>('/integrations/opencode/connect', { method: 'POST' }),
    );
  }

  async disconnectOpenCode(): Promise<OpenCodeConnectionStatus> {
    return openCodeConnectionStatusSchema.parse(
      await this.request<unknown>('/integrations/opencode/disconnect', { method: 'POST' }),
    );
  }

  async setOpenCodeAutoConnect(enabled: boolean): Promise<OpenCodeConnectionStatus> {
    const body = autoConnectPreferenceSchema.parse({ enabled });
    return openCodeConnectionStatusSchema.parse(
      await this.request<unknown>('/integrations/opencode/auto-connect', {
        method: 'PUT',
        body: JSON.stringify(body),
      }),
    );
  }

  async listModels(workspaceId: string): Promise<ProviderModel[]> {
    return this.request<ProviderModel[]>(`/workspaces/${encodeURIComponent(workspaceId)}/models`);
  }

  async listPendingApprovals(
    workspaceId: string,
    sessionId: string,
  ): Promise<{
    permissions: ProviderPermission[];
    questions: ProviderQuestion[];
    status: 'running' | 'idle';
  }> {
    return this.request(
      `/workspaces/${encodeURIComponent(workspaceId)}/sessions/${encodeURIComponent(sessionId)}/approvals`,
    );
  }

  async createExecution(
    input: Omit<Extract<HostCommand, { type: 'create_execution' }>, 'type'>,
  ): Promise<{ executionId: string; sessionId: string }> {
    return this.command({ type: 'create_execution', ...input });
  }

  async sendMessage(
    input: Omit<Extract<HostCommand, { type: 'send_message' }>, 'type'>,
  ): Promise<{ messageId: string }> {
    return this.command({ type: 'send_message', ...input });
  }

  async stopSession(
    input: Omit<Extract<HostCommand, { type: 'stop_session' }>, 'type'>,
  ): Promise<{ stopped: boolean }> {
    return this.command({ type: 'stop_session', ...input });
  }

  async resolveApproval(
    input:
      | {
          workspaceId: string;
          sessionId: string;
          kind: 'permission';
          requestId: string;
          decision: 'once' | 'always' | 'reject';
          message?: string;
        }
      | {
          workspaceId: string;
          sessionId: string;
          kind: 'question';
          requestId: string;
          answer: Record<string, string | number | boolean | string[]>;
        },
  ): Promise<unknown> {
    return this.command({ type: 'resolve_approval', ...input });
  }

  async command<T = unknown>(command: HostCommand): Promise<T> {
    return this.request<T>('/commands', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(command),
    });
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    let response: Response;
    try {
      response = await this.fetcher(this.baseUrl + path, {
        ...init,
        headers: {
          authorization: `Bearer ${this.options.token}`,
          ...init.headers,
        },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new AgentHostError(
        502,
        'agent_host_unavailable',
        'Agent Host is unavailable. Check that it is running, then retry.',
        { cause: error },
      );
    }
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const details =
        typeof payload === 'object' && payload !== null
          ? (payload as { error?: unknown; message?: unknown })
          : {};
      throw new AgentHostError(
        response.status,
        typeof details.error === 'string' ? details.error : 'host_request_failed',
        typeof details.message === 'string' ? details.message : 'Agent Host request failed',
      );
    }
    return payload as T;
  }
}
