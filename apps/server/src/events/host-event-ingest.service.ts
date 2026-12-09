import { createHash } from 'node:crypto';
import type { HostEvent } from '@forgelane/contracts';
import type {
  ApprovalRepository,
  EventRepository,
  ExecutionRepository,
  SessionRepository,
} from '@forgelane/database';
import type { EventBus } from './event-bus';

export interface HostEventIngestDependencies {
  sessions: Pick<SessionRepository, 'getByProviderSessionId'>;
  events: Pick<EventRepository, 'append'>;
  executions: Pick<ExecutionRepository, 'finish'>;
  approvals: Pick<
    ApprovalRepository,
    'upsertPending' | 'markStaleForSession' | 'resolveByProviderRequestId'
  >;
  eventBus: Pick<EventBus, 'publish'>;
}

export class HostEventIngestService {
  constructor(private readonly dependencies: HostEventIngestDependencies) {}

  async handle(
    event: HostEvent,
  ): Promise<{ accepted: true; duplicate: boolean; cursor?: number; ignored?: boolean }> {
    if (event.type !== 'provider.event') return { accepted: true, duplicate: false };
    const providerSessionId = event.sessionId ?? sessionIdFromPayload(event);
    if (!providerSessionId) return { accepted: true, duplicate: false, ignored: true };

    const session = await this.dependencies.sessions.getByProviderSessionId(
      event.provider,
      providerSessionId,
    );
    // OpenCode's event stream is service-wide and includes sessions started
    // outside ForgeLane. Acknowledge those events instead of returning 409:
    // the Host forwarder is ordered, so retrying an unrelated session forever
    // would block every subsequent ForgeLane event (including execution end).
    if (!session) return { accepted: true, duplicate: false, ignored: true };

    const providerEventId =
      event.providerEventId ??
      createHash('sha256').update(JSON.stringify(event.payload)).digest('hex');
    const occurredAt = event.occurredAt ?? Math.floor(Date.now() / 1000);
    const createdAt = new Date(occurredAt < 1_000_000_000_000 ? occurredAt * 1000 : occurredAt);
    const appended = await this.dependencies.events.append({
      sessionId: session.id,
      provider: event.provider,
      providerEventId,
      eventType: event.eventType,
      payload: event.payload,
      createdAt,
    });

    if (
      event.eventType === 'permission.asked' ||
      event.eventType === 'permission.updated' ||
      event.eventType === 'form.created' ||
      event.eventType === 'question.asked'
    ) {
      const root = asRecord(event.payload);
      const data = asRecord(Reflect.get(root, 'data'));
      const form = asRecord(Reflect.get(data, 'form'));
      const isForm = event.eventType === 'form.created';
      const requestId = isForm
        ? stringValue(Reflect.get(form, 'id'))
        : (stringValue(Reflect.get(data, 'id')) ?? stringValue(Reflect.get(data, 'requestID')));
      if (requestId) {
        const isPermission =
          event.eventType === 'permission.asked' || event.eventType === 'permission.updated';
        const rawQuestions = Reflect.get(data, 'questions');
        const questions = Array.isArray(rawQuestions) ? rawQuestions : [];
        const firstQuestion = asRecord(questions[0]);
        const title = isPermission
          ? (stringValue(Reflect.get(data, 'action')) ??
            stringValue(Reflect.get(data, 'permission')) ??
            'Permission request')
          : (stringValue(Reflect.get(form, 'title')) ??
            stringValue(Reflect.get(firstQuestion, 'header')) ??
            stringValue(Reflect.get(firstQuestion, 'question')) ??
            'Agent needs an answer');
        await this.dependencies.approvals.upsertPending({
          sessionId: session.id,
          providerRequestId: requestId,
          kind: isPermission ? 'permission' : 'decision',
          title,
          payload: event.payload,
        });
      }
    }

    if (
      event.eventType === 'permission.replied' ||
      event.eventType === 'form.replied' ||
      event.eventType === 'form.cancelled'
    ) {
      const root = asRecord(event.payload);
      const data = asRecord(Reflect.get(root, 'data'));
      const isPermission = event.eventType === 'permission.replied';
      const requestId = isPermission
        ? (stringValue(Reflect.get(data, 'requestID')) ?? stringValue(Reflect.get(data, 'id')))
        : stringValue(Reflect.get(data, 'id'));
      const reply = stringValue(Reflect.get(data, 'reply'));
      const permissionStatus =
        reply === 'reject'
          ? 'denied'
          : reply === 'once' || reply === 'always'
            ? 'approved'
            : undefined;
      if (requestId && (!isPermission || permissionStatus)) {
        const answer = Reflect.get(data, 'answer');
        await this.dependencies.approvals.resolveByProviderRequestId({
          sessionId: session.id,
          providerRequestId: requestId,
          status: isPermission
            ? (permissionStatus ?? 'denied')
            : event.eventType === 'form.replied'
              ? 'answered'
              : 'stale',
          resolution: isPermission
            ? {
                kind: 'permission',
                decision: reply === 'once' || reply === 'always' ? reply : 'reject',
              }
            : event.eventType === 'form.replied'
              ? { kind: 'decision', answer: answer ?? {} }
              : { kind: 'decision', cancelled: true },
        });
      }
    }

    const terminalOutcome = executionOutcome(event.eventType);
    if (terminalOutcome) {
      await this.dependencies.approvals.markStaleForSession(session.id);
      await this.dependencies.executions.finish(session.executionId, terminalOutcome);
    } else if (event.eventType === 'session.error') {
      await this.dependencies.approvals.markStaleForSession(session.id);
      await this.dependencies.executions.finish(session.executionId, 'failed');
    }

    if (appended.inserted) this.dependencies.eventBus.publish(appended.event);
    return {
      accepted: true,
      duplicate: !appended.inserted,
      cursor: appended.event.id,
    };
  }
}

function executionOutcome(eventType: string): 'completed' | 'failed' | 'stopped' | undefined {
  switch (eventType) {
    // OpenCode 2.4.5 emits execution.* terminal events; session.idle is
    // retained for compatible providers/older event transports.
    case 'session.idle':
    case 'session.execution.succeeded':
      return 'completed';
    case 'session.execution.failed':
    case 'session.error':
      return 'failed';
    case 'session.execution.cancelled':
    case 'session.execution.stopped':
    case 'session.execution.interrupted':
      return 'stopped';
    default:
      return undefined;
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function sessionIdFromPayload(
  event: Extract<HostEvent, { type: 'provider.event' }>,
): string | undefined {
  const root = asRecord(event.payload);
  const data = asRecord(Reflect.get(root, 'data'));
  const properties = asRecord(Reflect.get(root, 'properties'));
  const info = asRecord(Reflect.get(properties, 'info'));
  const form = asRecord(Reflect.get(data, 'form'));
  const direct =
    stringValue(Reflect.get(root, 'sessionId')) ??
    stringValue(Reflect.get(root, 'sessionID')) ??
    stringValue(Reflect.get(data, 'sessionID')) ??
    stringValue(Reflect.get(form, 'sessionID')) ??
    stringValue(Reflect.get(info, 'sessionID'));
  if (direct) return direct;
  return event.eventType.startsWith('session.') ? stringValue(Reflect.get(info, 'id')) : undefined;
}
