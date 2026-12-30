import type { AgentProvider, ProviderEvent } from '@forgelane/agent-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HostStateStore } from './host-state-store';
import { OpenCodeRuntime } from './opencode-runtime';

function createProvider(healthStatus: 'healthy' | 'unavailable' = 'healthy') {
  const provider: AgentProvider = {
    id: 'opencode',
    capabilities: {
      modelSelection: true,
      permissionApproval: true,
      structuredQuestions: true,
    },
    health: vi.fn().mockResolvedValue({
      status: healthStatus,
      ...(healthStatus === 'healthy' ? { version: '2.4.5' } : {}),
    }),
    createSession: vi
      .fn()
      .mockResolvedValue({ id: 'session-1', title: 'Task', directory: 'C:\\repo' }),
    resumeSession: vi
      .fn()
      .mockResolvedValue({ id: 'session-1', title: 'Task', directory: 'C:\\repo' }),
    switchModel: vi.fn().mockResolvedValue(undefined),
    sendMessage: vi.fn().mockResolvedValue({ messageId: 'message-1' }),
    stopSession: vi.fn().mockResolvedValue({ stopped: true }),
    getSessionStatus: vi.fn().mockResolvedValue('idle'),
    listMessages: vi.fn().mockResolvedValue({ items: [] }),
    listModels: vi.fn().mockResolvedValue([]),
    listPermissions: vi.fn().mockResolvedValue([]),
    replyPermission: vi.fn().mockResolvedValue(undefined),
    listQuestions: vi.fn().mockResolvedValue([]),
    replyQuestion: vi.fn().mockResolvedValue(undefined),
    cancelQuestion: vi.fn().mockResolvedValue(undefined),
    subscribeEvents: async function* (_input?: {
      signal?: AbortSignal;
    }): AsyncIterable<ProviderEvent> {
      await new Promise<void>((resolve) => {
        _input?.signal?.addEventListener('abort', () => resolve(), { once: true });
      });
    },
    close: vi.fn().mockResolvedValue(undefined),
  };
  return provider;
}

function createStateStore(autoConnect: boolean): HostStateStore & {
  loadAutoConnect: ReturnType<typeof vi.fn>;
  saveAutoConnect: ReturnType<typeof vi.fn>;
} {
  return {
    loadAutoConnect: vi.fn().mockResolvedValue(autoConnect),
    saveAutoConnect: vi.fn().mockResolvedValue(undefined),
  };
}

describe('OpenCodeRuntime', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('connects during initialization when persisted auto-connect is enabled', async () => {
    const provider = createProvider();
    const stateStore = createStateStore(true);
    const runtime = new OpenCodeRuntime({
      stateStore,
      connectService: vi.fn().mockResolvedValue({
        baseUrl: 'http://127.0.0.1:28894',
        password: 'never-return-this-secret',
      }),
      createProvider: vi.fn().mockReturnValue(provider),
    });

    await expect(runtime.initialize()).resolves.toEqual({
      state: 'connected',
      autoConnect: true,
      version: '2.4.5',
    });
    expect(provider.health).toHaveBeenCalledOnce();
    expect(JSON.stringify(await runtime.getStatus())).not.toContain('never-return-this-secret');
    await runtime.close();
  });

  it('stays available and disconnected when persisted auto-connect is disabled', async () => {
    const connectService = vi.fn();
    const runtime = new OpenCodeRuntime({
      stateStore: createStateStore(false),
      connectService,
    });

    await expect(runtime.initialize()).resolves.toEqual({
      state: 'disconnected',
      autoConnect: false,
    });
    expect(connectService).not.toHaveBeenCalled();
    await expect(
      runtime.execute(
        { type: 'stop_session', workspaceId: 'workspace-main', sessionId: 'ses_1' },
        'C:\\repo',
      ),
    ).rejects.toMatchObject({
      status: 503,
      code: 'opencode_disconnected',
    });
  });

  it('reports an auto-connect failure without preventing Host initialization', async () => {
    const runtime = new OpenCodeRuntime({
      stateStore: createStateStore(true),
      connectService: vi.fn().mockRejectedValue(new Error('CLI unavailable')),
    });

    await expect(runtime.initialize()).resolves.toMatchObject({
      state: 'error',
      autoConnect: true,
      message: expect.stringContaining('Could not connect'),
    });
  });

  it('returns the connecting state without waiting for startup connection to finish', async () => {
    let finishConnect!: (connection: { baseUrl: string; password: string }) => void;
    const runtime = new OpenCodeRuntime({
      stateStore: createStateStore(true),
      connectService: () =>
        new Promise((resolve) => {
          finishConnect = resolve;
        }),
      createProvider: vi.fn().mockReturnValue(createProvider()),
    });

    const initializing = runtime.initialize();
    await vi.waitFor(() => expect(finishConnect).toBeTypeOf('function'));
    await expect(runtime.getStatus()).resolves.toMatchObject({ state: 'connecting' });
    finishConnect({ baseUrl: 'http://127.0.0.1:28894', password: 'secret' });
    await initializing;
    await runtime.close();
  });

  it('disconnects without stopping OpenCode and persists auto-connect as disabled', async () => {
    const provider = createProvider();
    const stateStore = createStateStore(true);
    const runtime = new OpenCodeRuntime({
      stateStore,
      connectService: vi.fn().mockResolvedValue({
        baseUrl: 'http://127.0.0.1:28894',
        password: 'secret',
      }),
      createProvider: vi.fn().mockReturnValue(provider),
    });
    await runtime.initialize();

    await expect(runtime.disconnect()).resolves.toEqual({
      state: 'disconnected',
      autoConnect: false,
    });
    expect(stateStore.saveAutoConnect).toHaveBeenCalledWith(false);
    expect(provider.close).toHaveBeenCalledOnce();
    await runtime.close();
  });

  it('keeps auto-connect disabled after a manual connection', async () => {
    const provider = createProvider();
    const stateStore = createStateStore(false);
    const runtime = new OpenCodeRuntime({
      stateStore,
      connectService: vi.fn().mockResolvedValue({
        baseUrl: 'http://127.0.0.1:28894',
        password: 'secret',
      }),
      createProvider: vi.fn().mockReturnValue(provider),
    });
    await runtime.initialize();

    await expect(runtime.connect()).resolves.toMatchObject({
      state: 'connected',
      autoConnect: false,
    });
    expect(stateStore.saveAutoConnect).not.toHaveBeenCalled();
    await runtime.close();
  });

  it('persists and applies the enabled auto-connect preference', async () => {
    const provider = createProvider();
    const stateStore = createStateStore(false);
    const runtime = new OpenCodeRuntime({
      stateStore,
      connectService: vi.fn().mockResolvedValue({
        baseUrl: 'http://127.0.0.1:28894',
        password: 'secret',
      }),
      createProvider: vi.fn().mockReturnValue(provider),
    });
    await runtime.initialize();

    await expect(runtime.setAutoConnect(true)).resolves.toMatchObject({
      state: 'connected',
      autoConnect: true,
    });
    expect(stateStore.saveAutoConnect).toHaveBeenCalledWith(true);
    await runtime.close();
  });
});
