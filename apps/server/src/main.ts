import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ApprovalRepository,
  createDatabase,
  EventRepository,
  ExecutionRepository,
  ProjectRepository,
  SessionRepository,
  TaskRepository,
} from '@forgelane/database';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { buildServer } from './app';
import { StaticTokenAuthAdapter } from './auth/local-auth';
import { InMemoryEventBus } from './events/event-bus';
import { HostEventIngestService } from './events/host-event-ingest.service';
import { AgentHostClient } from './host/agent-host-client';
import { ApprovalService } from './modules/approvals/approval.service';
import { ExecutionService } from './modules/executions/execution.service';
import { ReviewService } from './modules/reviews/review.service';

async function start(): Promise<void> {
  const databaseUrl = Reflect.get(process.env, 'DATABASE_URL') as string | undefined;
  const authToken = Reflect.get(process.env, 'FORGELANE_AUTH_TOKEN') as string | undefined;
  const hostToken = Reflect.get(process.env, 'FORGELANE_HOST_TOKEN') as string | undefined;
  const tailscaleAllowedUsers = String(
    Reflect.get(process.env, 'FORGELANE_TAILSCALE_ALLOWED_USERS') ?? '',
  )
    .split(',')
    .map((user) => user.trim().toLowerCase())
    .filter(Boolean);
  const hostUrl = Reflect.get(process.env, 'FORGELANE_HOST_URL') as string | undefined;
  const port = Number(Reflect.get(process.env, 'PORT') ?? 3001);
  const bindAddress = String(Reflect.get(process.env, 'FORGELANE_SERVER_BIND') ?? '127.0.0.1');

  if (!databaseUrl) throw new Error('DATABASE_URL is required');
  if (!authToken || authToken.length < 32) {
    throw new Error('FORGELANE_AUTH_TOKEN must be at least 32 characters');
  }
  if (!hostToken || hostToken.length < 32) {
    throw new Error('FORGELANE_HOST_TOKEN must be at least 32 characters');
  }
  if (!hostUrl) throw new Error('FORGELANE_HOST_URL is required');

  const { db, pool } = createDatabase(databaseUrl);
  const migrationsFolder = resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../../packages/database/drizzle',
  );
  await migrate(db, { migrationsFolder });
  const eventBus = new InMemoryEventBus();
  const projects = new ProjectRepository(db);
  const tasks = new TaskRepository(db);
  const events = new EventRepository(db);
  const executions = new ExecutionRepository(db);
  const sessions = new SessionRepository(db);
  const approvals = new ApprovalRepository(db);
  const host = new AgentHostClient({ baseUrl: hostUrl, token: hostToken });
  const executionService = new ExecutionService({ tasks, projects, executions, sessions, host });
  const hostEventIngest = new HostEventIngestService({
    sessions,
    events,
    executions,
    approvals,
    eventBus,
  });
  const approvalService = new ApprovalService({
    approvals,
    sessions,
    activeSessions: executions,
    executions: executionService,
    executionLifecycle: executions,
    host,
  });
  const reviewService = new ReviewService({ tasks, executions: executionService });
  const app = await buildServer({
    projects,
    tasks,
    events,
    eventBus,
    auth: new StaticTokenAuthAdapter(authToken),
    tailscaleAuth: { allowedUsers: tailscaleAllowedUsers },
    hostAuth: new StaticTokenAuthAdapter(hostToken),
    hostEventIngest,
    executionService,
    approvalService,
    reviewService,
  });

  app.addHook('onClose', async () => {
    await pool.end();
  });
  await app.listen({ host: bindAddress, port });
}

start().catch((error: unknown) => {
  process.stderr.write([String(error), ''].join('\n'));
  process.exitCode = 1;
});
