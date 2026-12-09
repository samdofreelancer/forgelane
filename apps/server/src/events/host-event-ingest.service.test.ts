import { describe, expect, it, vi } from 'vitest';
import { HostEventIngestService } from './host-event-ingest.service';

const session = {
  id: '44444444-4444-4444-8444-444444444444',
  executionId: '33333333-3333-4333-8333-333333333333',
  provider: 'opencode',
  providerSessionId: 'provider-session-1',
  title: 'Feature',
  createdAt: new Date('2026-12-05T00:00:00.000Z'),
};
const storedEvent = {
  id: 9,
  sessionId: session.id,
  provider: 'opencode',
  providerEventId: 'evt-9',
  eventType: 'session.idle',
  payload: { id: 'evt-9' },
  createdAt: new Date('2026-12-05T00:00:01.000Z'),
};

function setup() {
  return {
    sessions: { getByProviderSessionId: vi.fn().mockResolvedValue(session) },
    events: { append: vi.fn().mockResolvedValue({ inserted: true, event: storedEvent }) },
    executions: { finish: vi.fn().mockResolvedValue({ execution: {}, task: {} }) },
    approvals: {
      upsertPending: vi.fn().mockResolvedValue({ id: 'approval-1', status: 'pending' }),
      markStaleForSession: vi.fn().mockResolvedValue(undefined),
      resolveByProviderRequestId: vi.fn().mockResolvedValue(undefined),
    },
    eventBus: { publish: vi.fn() },
  };
}

describe('HostEventIngestService', () => {
  it('persists provider events before publishing them and moves idle executions to review', async () => {
    const dependencies = setup();
    const service = new HostEventIngestService(dependencies);

    const result = await service.handle({
      type: 'provider.event',
      provider: 'opencode',
      providerEventId: 'evt-9',
      sessionId: 'provider-session-1',
      eventType: 'session.idle',
      payload: { id: 'evt-9' },
      occurredAt: 1_797_000_000,
    });

    expect(dependencies.events.append).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: session.id,
        provider: 'opencode',
        providerEventId: 'evt-9',
        eventType: 'session.idle',
      }),
    );
    expect(dependencies.executions.finish).toHaveBeenCalledWith(session.executionId, 'completed');
    expect(dependencies.approvals.markStaleForSession).toHaveBeenCalledWith(session.id);
    const appendOrder = dependencies.events.append.mock.invocationCallOrder[0];
    const finishOrder = dependencies.executions.finish.mock.invocationCallOrder[0];
    const publishOrder = dependencies.eventBus.publish.mock.invocationCallOrder[0];
    expect(appendOrder).toBeDefined();
    expect(finishOrder).toBeDefined();
    expect(publishOrder).toBeDefined();
    expect(appendOrder).toBeLessThan(finishOrder ?? Number.MAX_SAFE_INTEGER);
    expect(finishOrder).toBeLessThan(publishOrder ?? Number.MAX_SAFE_INTEGER);
    expect(result).toMatchObject({ accepted: true, duplicate: false, cursor: 9 });
  });

  it('finishes an execution when OpenCode emits its native execution.succeeded terminal event', async () => {
    const dependencies = setup();
    const service = new HostEventIngestService(dependencies);

    await service.handle({
      type: 'provider.event',
      provider: 'opencode',
      providerEventId: 'evt-execution-succeeded',
      sessionId: 'provider-session-1',
      eventType: 'session.execution.succeeded',
      payload: { type: 'session.execution.succeeded', data: { sessionID: 'provider-session-1' } },
    });

    expect(dependencies.executions.finish).toHaveBeenCalledWith(session.executionId, 'completed');
  });

  it('marks failed and cancelled native execution terminal events with the matching outcome', async () => {
    const dependencies = setup();
    const service = new HostEventIngestService(dependencies);

    await service.handle({
      type: 'provider.event',
      provider: 'opencode',
      providerEventId: 'evt-execution-failed',
      sessionId: 'provider-session-1',
      eventType: 'session.execution.failed',
      payload: { type: 'session.execution.failed' },
    });
    await service.handle({
      type: 'provider.event',
      provider: 'opencode',
      providerEventId: 'evt-execution-cancelled',
      sessionId: 'provider-session-1',
      eventType: 'session.execution.cancelled',
      payload: { type: 'session.execution.cancelled' },
    });

    expect(dependencies.executions.finish).toHaveBeenNthCalledWith(
      1,
      session.executionId,
      'failed',
    );
    expect(dependencies.executions.finish).toHaveBeenNthCalledWith(
      2,
      session.executionId,
      'stopped',
    );
  });

  it('normalizes OpenCode 2.4.5 permission.asked events into the inbox', async () => {
    const dependencies = setup();
    const service = new HostEventIngestService(dependencies);

    await service.handle({
      type: 'provider.event',
      provider: 'opencode',
      providerEventId: 'evt-permission-asked',
      sessionId: 'provider-session-1',
      eventType: 'permission.asked',
      payload: {
        data: {
          id: 'permission-2',
          sessionID: 'provider-session-1',
          action: 'shell',
          resources: ['echo hello'],
          message: 'Allow this command?',
        },
      },
    });

    expect(dependencies.approvals.upsertPending).toHaveBeenCalledWith({
      sessionId: session.id,
      providerRequestId: 'permission-2',
      kind: 'permission',
      title: 'shell',
      payload: {
        data: {
          id: 'permission-2',
          sessionID: 'provider-session-1',
          action: 'shell',
          resources: ['echo hello'],
          message: 'Allow this command?',
        },
      },
    });
  });

  it('normalizes OpenCode 2.4.5 form.created events into decision approvals', async () => {
    const dependencies = setup();
    const service = new HostEventIngestService(dependencies);
    const payload = {
      data: {
        form: {
          id: 'form-1',
          sessionID: 'provider-session-1',
          title: 'Choose an approach',
          fields: [{ key: 'approach', type: 'string', title: 'Approach' }],
        },
      },
    };

    await service.handle({
      type: 'provider.event',
      provider: 'opencode',
      providerEventId: 'evt-form-created',
      sessionId: 'provider-session-1',
      eventType: 'form.created',
      payload,
    });

    expect(dependencies.approvals.upsertPending).toHaveBeenCalledWith({
      sessionId: session.id,
      providerRequestId: 'form-1',
      kind: 'decision',
      title: 'Choose an approach',
      payload,
    });
  });

  it('persists native permission and form replies so requests resolved outside ForgeLane disappear', async () => {
    const dependencies = setup();
    const service = new HostEventIngestService(dependencies);

    await service.handle({
      type: 'provider.event',
      provider: 'opencode',
      providerEventId: 'evt-permission-replied',
      sessionId: 'provider-session-1',
      eventType: 'permission.replied',
      payload: { data: { requestID: 'permission-2', reply: 'reject' } },
    });
    await service.handle({
      type: 'provider.event',
      provider: 'opencode',
      providerEventId: 'evt-form-replied',
      sessionId: 'provider-session-1',
      eventType: 'form.replied',
      payload: { data: { id: 'form-1', answer: { approach: 'Option A' } } },
    });
    await service.handle({
      type: 'provider.event',
      provider: 'opencode',
      providerEventId: 'evt-form-cancelled',
      sessionId: 'provider-session-1',
      eventType: 'form.cancelled',
      payload: { data: { id: 'form-2', sessionID: 'provider-session-1' } },
    });

    expect(dependencies.approvals.resolveByProviderRequestId).toHaveBeenNthCalledWith(1, {
      sessionId: session.id,
      providerRequestId: 'permission-2',
      status: 'denied',
      resolution: { kind: 'permission', decision: 'reject' },
    });
    expect(dependencies.approvals.resolveByProviderRequestId).toHaveBeenNthCalledWith(2, {
      sessionId: session.id,
      providerRequestId: 'form-1',
      status: 'answered',
      resolution: { kind: 'decision', answer: { approach: 'Option A' } },
    });
    expect(dependencies.approvals.resolveByProviderRequestId).toHaveBeenNthCalledWith(3, {
      sessionId: session.id,
      providerRequestId: 'form-2',
      status: 'stale',
      resolution: { kind: 'decision', cancelled: true },
    });
  });

  it('does not infer approval when a native permission reply has an unknown decision', async () => {
    const dependencies = setup();
    const service = new HostEventIngestService(dependencies);

    await service.handle({
      type: 'provider.event',
      provider: 'opencode',
      providerEventId: 'evt-permission-replied-unknown',
      sessionId: 'provider-session-1',
      eventType: 'permission.replied',
      payload: { data: { requestID: 'permission-unknown', reply: 'unexpected' } },
    });

    expect(dependencies.approvals.resolveByProviderRequestId).not.toHaveBeenCalled();
  });

  it('retries idempotent lifecycle side effects after duplicate delivery but does not republish', async () => {
    const dependencies = setup();
    dependencies.events.append.mockResolvedValue({ inserted: false, event: storedEvent });
    const service = new HostEventIngestService(dependencies);

    const result = await service.handle({
      type: 'provider.event',
      provider: 'opencode',
      providerEventId: 'evt-9',
      sessionId: 'provider-session-1',
      eventType: 'session.idle',
      payload: { id: 'evt-9' },
      occurredAt: 1_797_000_000,
    });

    expect(dependencies.executions.finish).toHaveBeenCalledWith(session.executionId, 'completed');
    expect(dependencies.eventBus.publish).not.toHaveBeenCalled();
    expect(result).toMatchObject({ accepted: true, duplicate: true, cursor: 9 });
  });

  it('acknowledges and ignores provider sessions not registered by ForgeLane', async () => {
    const dependencies = setup();
    dependencies.sessions.getByProviderSessionId.mockResolvedValue(null);
    const service = new HostEventIngestService(dependencies);

    await expect(
      service.handle({
        type: 'provider.event',
        provider: 'opencode',
        providerEventId: 'evt-10',
        sessionId: 'external-session',
        eventType: 'message.updated',
        payload: {},
        occurredAt: 1_797_000_001,
      }),
    ).resolves.toEqual({ accepted: true, duplicate: false, ignored: true });
    expect(dependencies.events.append).not.toHaveBeenCalled();
  });

  it('accepts unscoped provider lifecycle events without stopping the Host event stream', async () => {
    const dependencies = setup();
    const service = new HostEventIngestService(dependencies);
    const result = await service.handle({
      type: 'provider.event',
      provider: 'opencode',
      eventType: 'server.connected',
      payload: { data: { connected: true } },
    });
    expect(result).toEqual({ accepted: true, duplicate: false, ignored: true });
    expect(dependencies.events.append).not.toHaveBeenCalled();
  });

  it('persists native permission requests in the durable Action Required inbox', async () => {
    const dependencies = setup();
    const service = new HostEventIngestService(dependencies);
    await service.handle({
      type: 'provider.event',
      provider: 'opencode',
      providerEventId: 'permission-event-1',
      sessionId: 'provider-session-1',
      eventType: 'permission.updated',
      payload: {
        data: { id: 'permission-1', sessionID: 'provider-session-1', permission: 'bash' },
      },
    });
    expect(dependencies.approvals.upsertPending).toHaveBeenCalledWith({
      sessionId: session.id,
      providerRequestId: 'permission-1',
      kind: 'permission',
      title: 'bash',
      payload: {
        data: { id: 'permission-1', sessionID: 'provider-session-1', permission: 'bash' },
      },
    });
  });

  it('persists native question requests as decisions and marks pending requests stale on session error', async () => {
    const dependencies = setup();
    const service = new HostEventIngestService(dependencies);
    await service.handle({
      type: 'provider.event',
      provider: 'opencode',
      providerEventId: 'question-event-1',
      sessionId: 'provider-session-1',
      eventType: 'question.asked',
      payload: { data: { id: 'question-1', questions: [{ header: 'Choose approach' }] } },
    });
    expect(dependencies.approvals.upsertPending).toHaveBeenCalledWith(
      expect.objectContaining({
        providerRequestId: 'question-1',
        kind: 'decision',
        title: 'Choose approach',
      }),
    );

    await service.handle({
      type: 'provider.event',
      provider: 'opencode',
      providerEventId: 'session-error-1',
      sessionId: 'provider-session-1',
      eventType: 'session.error',
      payload: { data: { message: 'Disconnected' } },
    });
    expect(dependencies.approvals.markStaleForSession).toHaveBeenCalledWith(session.id);
  });
});
