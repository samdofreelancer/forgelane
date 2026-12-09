import { describe, expect, it } from 'vitest';
import { sanitizeProviderPayloadForClient } from './event-stream.routes';

describe('sanitizeProviderPayloadForClient', () => {
  it('removes provider workspace metadata and redacts absolute paths recursively', () => {
    const payload = {
      location: { directory: 'D:\\Working\\private-project' },
      data: {
        sessionID: 'provider-session',
        directory: 'D:\\Working\\private-project',
        content: [{ text: 'Read D:\\Working\\private-project\\README.md successfully' }],
      },
    };

    expect(sanitizeProviderPayloadForClient(payload)).toEqual({
      data: {
        sessionID: 'provider-session',
        content: [{ text: 'Read [workspace path redacted]' }],
      },
    });
    // The sanitizer returns a client projection; it does not mutate the durable raw payload.
    expect(payload.location.directory).toBe('D:\\Working\\private-project');
  });
});
