import type { OpenCodeClient } from '@opencode/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OpenCodeProvider } from './provider';

async function* events(items: unknown[]) {
  for (const item of items) yield item;
}

describe('OpenCodeProvider', () => {
  const client = {
    server: { info: vi.fn() },
    session: {
      create: vi.fn(),
      get: vi.fn(),
      active: vi.fn(),
      prompt: vi.fn(),
      interrupt: vi.fn(),
      form: { list: vi.fn(), get: vi.fn(), reply: vi.fn(), cancel: vi.fn() },
    },
    message: { list: vi.fn() },
    model: { list: vi.fn() },
    permission: { list: vi.fn(), reply: vi.fn() },
    event: { subscribe: vi.fn() },
    close: vi.fn(),
  } as unknown as OpenCodeClient;

  let provider: OpenCodeProvider;

  beforeEach(() => {
    vi.clearAllMocks();
    provider = new OpenCodeProvider(client);
  });

  it('reports the OpenCode server version', async () => {
    vi.mocked(client.server.info).mockResolvedValue({ version: '2.4.5' } as never);

    await expect(provider.health()).resolves.toEqual({
      status: 'healthy',
      version: '2.4.5',
    });
  });

  it('creates sessions in the registered workspace directory', async () => {
    vi.mocked(client.session.create).mockResolvedValue({
      id: 'ses_123',
      title: 'Build feature',
      location: { directory: 'D:/work/repo' },
    } as never);

    await expect(
      provider.createSession({
        directory: 'D:/work/repo',
        title: 'Build feature',
        model: { providerId: 'anthropic', modelId: 'claude-sonnet-5-5' },
      }),
    ).resolves.toMatchObject({
      id: 'ses_123',
      title: 'Build feature',
      directory: 'D:/work/repo',
    });

    expect(client.session.create).toHaveBeenCalledWith({
      location: { directory: 'D:/work/repo' },
      title: 'Build feature',
      model: { providerID: 'anthropic', id: 'claude-sonnet-5-5' },
    });
  });

  it('resumes an existing session without creating a new one', async () => {
    vi.mocked(client.session.get).mockResolvedValue({
      id: 'ses_existing',
      title: 'Existing session',
      location: { directory: 'D:/work/repo' },
    } as never);

    await expect(provider.resumeSession({ sessionId: 'ses_existing' })).resolves.toMatchObject({
      id: 'ses_existing',
      title: 'Existing session',
    });
    expect(client.session.create).not.toHaveBeenCalled();
  });

  it('sends a prompt and returns the provider inbox message ID', async () => {
    vi.mocked(client.session.prompt).mockResolvedValue({ id: 'msg_123' } as never);

    await expect(
      provider.sendMessage({
        sessionId: 'ses_123',
        text: 'Implement the feature',
        delivery: 'queue',
      }),
    ).resolves.toEqual({ messageId: 'msg_123' });

    expect(client.session.prompt).toHaveBeenCalledWith({
      sessionID: 'ses_123',
      text: 'Implement the feature',
      delivery: 'queue',
    });
  });

  it('interrupts a session and reports whether it was running', async () => {
    vi.mocked(client.session.interrupt).mockResolvedValue({ interrupted: true } as never);

    await expect(provider.stopSession({ sessionId: 'ses_123' })).resolves.toEqual({
      stopped: true,
    });
  });

  it('reads running status from the active-session snapshot', async () => {
    vi.mocked(client.session.active).mockResolvedValue({
      ses_running: { type: 'running' },
    } as never);

    await expect(provider.getSessionStatus({ sessionId: 'ses_running' })).resolves.toEqual(
      'running',
    );
    await expect(provider.getSessionStatus({ sessionId: 'ses_idle' })).resolves.toEqual('idle');
  });

  it('normalizes known events and preserves unknown provider events', async () => {
    const signal = new AbortController().signal;
    const raw = [
      {
        id: 'evt_1',
        created: 100,
        type: 'session.execution.started',
        data: { sessionID: 'ses_123' },
      },
      {
        id: 'evt_2',
        created: 101,
        type: 'future.provider.event',
        data: { sessionID: 'ses_123', extra: true },
      },
    ];
    vi.mocked(client.event.subscribe).mockReturnValue(events(raw) as never);

    const received = [];
    for await (const event of provider.subscribeEvents({ signal })) received.push(event);

    const subscription = vi.mocked(client.event.subscribe).mock.calls[0]?.[0];
    expect(subscription?.signal).toBeInstanceOf(AbortSignal);
    expect(subscription?.signal).not.toBe(signal);
    expect(received).toEqual([
      {
        id: 'evt_1',
        type: 'session.execution.started',
        sessionId: 'ses_123',
        occurredAt: 100,
        payload: raw[0],
      },
      {
        id: 'evt_2',
        type: 'future.provider.event',
        sessionId: 'ses_123',
        occurredAt: 101,
        payload: raw[1],
      },
    ]);
  });

  it('lists and resolves native permission requests', async () => {
    vi.mocked(client.permission.list).mockResolvedValue([
      {
        id: 'perm_1',
        sessionID: 'ses_123',
        action: 'bash',
        resources: ['git status'],
      },
    ] as never);

    await expect(provider.listPermissions({ sessionId: 'ses_123' })).resolves.toMatchObject([
      { id: 'perm_1', sessionId: 'ses_123', action: 'bash', resources: ['git status'] },
    ]);
    await provider.replyPermission({
      sessionId: 'ses_123',
      requestId: 'perm_1',
      decision: 'once',
    });
    expect(client.permission.reply).toHaveBeenCalledWith({
      sessionID: 'ses_123',
      requestID: 'perm_1',
      decision: 'once',
    });
  });

  it('supports structured questions through native session forms', async () => {
    vi.mocked(client.session.form.list).mockResolvedValue([
      { id: 'form_1', sessionID: 'ses_123', title: 'Choose approach', fields: [] },
    ] as never);
    vi.mocked(client.session.form.get).mockResolvedValue({
      id: 'form_1',
      sessionID: 'ses_123',
      title: 'Choose approach',
      fields: [],
      state: { status: 'pending' },
    } as never);

    await expect(provider.listQuestions({ sessionId: 'ses_123' })).resolves.toMatchObject([
      { id: 'form_1', title: 'Choose approach', status: 'pending' },
    ]);
    await provider.replyQuestion({
      sessionId: 'ses_123',
      formId: 'form_1',
      answer: { approach: 'safe' },
    });
    expect(client.session.form.reply).toHaveBeenCalledWith({
      sessionID: 'ses_123',
      formID: 'form_1',
      answer: { approach: 'safe' },
    });
  });

  it('exposes native permission and structured-question capabilities', async () => {
    await provider.close();
    expect(provider.capabilities).toMatchObject({
      permissionApproval: true,
      structuredQuestions: true,
    });
  });

  it('lists chat models and preserves enabled status from the shared OpenCode service', async () => {
    vi.mocked(client.model.list).mockResolvedValue({
      location: { directory: 'D:/work/repo' },
      data: [
        {
          modelID: 'gpt-6',
          providerID: 'openai',
          name: 'GPT-6',
          enabled: true,
          status: 'active',
          family: 'gpt',
          type: 'chat',
        },
        {
          modelID: 'disabled-model',
          providerID: 'openai',
          name: 'Disabled',
          enabled: false,
          status: 'active',
          type: 'chat',
        },
      ],
    } as never);

    await expect(provider.listModels({ directory: 'D:/work/repo' })).resolves.toEqual([
      { id: 'gpt-6', providerId: 'openai', name: 'GPT-6', enabled: true, family: 'gpt' },
      { id: 'disabled-model', providerId: 'openai', name: 'Disabled', enabled: false },
    ]);
    expect(client.model.list).toHaveBeenCalledWith({ location: { directory: 'D:/work/repo' } });
  });
});
