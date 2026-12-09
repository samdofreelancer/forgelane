import { eventCursorSchema, sessionEventParamsSchema } from '@forgelane/contracts';
import type { FastifyInstance } from 'fastify';
import type { ServerDependencies } from '../../dependencies';
import { EventStreamService } from '../../events/event-stream';

const WORKSPACE_PATH_KEYS = new Set(['location', 'directory', 'cwd', 'worktree']);
const ABSOLUTE_PATH =
  /(?:[A-Za-z]:\\|\\\\[^\\\s]+\\|\/(?:workspace|workspaces|home|Users|mnt)\/)[^\r\n"'<>]*/g;

export function sanitizeProviderPayloadForClient(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeProviderPayloadForClient);
  if (typeof value === 'string') return value.replace(ABSOLUTE_PATH, '[workspace path redacted]');
  if (typeof value !== 'object' || value === null) return value;

  return Object.fromEntries(
    Object.entries(value).flatMap(([key, item]) =>
      WORKSPACE_PATH_KEYS.has(key.toLowerCase())
        ? []
        : [[key, sanitizeProviderPayloadForClient(item)]],
    ),
  );
}

export async function registerEventStreamRoutes(
  app: FastifyInstance,
  dependencies: ServerDependencies,
): Promise<void> {
  const stream = new EventStreamService(dependencies.events, dependencies.eventBus);

  app.get('/api/sessions/:sessionId/events', async (request, reply) => {
    const params = sessionEventParamsSchema.safeParse(request.params);
    const query = eventCursorSchema.safeParse(request.query);
    if (!params.success || !query.success) {
      return reply.code(400).send({
        error: 'validation_error',
        details: [
          ...(params.success ? [] : params.error.issues),
          ...(query.success ? [] : query.error.issues),
        ],
      });
    }

    reply.hijack();
    reply.raw.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });

    const closed = new Promise<void>((resolve) => {
      reply.raw.once('close', resolve);
    });

    const lastEventId = request.headers['last-event-id'];
    const headerCursor = typeof lastEventId === 'string' ? Number(lastEventId) : undefined;
    const cursor =
      Number.isSafeInteger(headerCursor) && (headerCursor ?? -1) >= 0
        ? Math.max(query.data.after, headerCursor ?? 0)
        : query.data.after;
    const unsubscribe = await stream.attach(
      params.data.sessionId,
      cursor,
      (event) => {
        const clientEvent = { ...event, payload: sanitizeProviderPayloadForClient(event.payload) };
        reply.raw.write(
          `id: ${event.id}\nevent: message\ndata: ${JSON.stringify(clientEvent)}\n\n`,
        );
      },
      () => {
        reply.raw.write(
          `event: stream.error\ndata: ${JSON.stringify({ message: 'Event stream temporarily unavailable' })}\n\n`,
        );
      },
    );

    await closed;
    unsubscribe();
  });
}
