import { describe, expect, it } from 'vitest';
import { mapOpenCodeEvent } from './event-mapper';

describe('OpenCode event mapper', () => {
  it('preserves the raw payload when an event type is not recognized', () => {
    const raw = {
      id: 'evt_99',
      created: 200,
      type: 'new.event.kind',
      data: { sessionID: 'ses_1' },
    };
    expect(mapOpenCodeEvent(raw)).toEqual({
      id: 'evt_99',
      type: 'new.event.kind',
      sessionId: 'ses_1',
      occurredAt: 200,
      payload: raw,
    });
  });

  it('maps events without a session ID without inventing one', () => {
    const raw = { id: 'evt_100', created: 201, type: 'provider.updated', data: {} };
    expect(mapOpenCodeEvent(raw)).toEqual({
      id: 'evt_100',
      type: 'provider.updated',
      sessionId: undefined,
      occurredAt: 201,
      payload: raw,
    });
  });

  it('extracts the session ID from OpenCode 2.4.5 form.created events', () => {
    const raw = {
      id: 'evt_form',
      created: 202,
      type: 'form.created',
      data: { form: { id: 'form_1', sessionID: 'ses_form' } },
    };

    expect(mapOpenCodeEvent(raw)).toMatchObject({
      id: 'evt_form',
      type: 'form.created',
      sessionId: 'ses_form',
      occurredAt: 202,
      payload: raw,
    });
  });
});
