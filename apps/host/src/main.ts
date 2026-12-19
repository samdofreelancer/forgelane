import { HostAuth } from './host-auth';
import { buildHostServer } from './host-server';
import { HttpHostEventSink } from './runtime/event-forwarder';
import { FileHostStateStore } from './runtime/host-state-store';
import { OpenCodeRuntime } from './runtime/opencode-runtime';
import { OpenCodeServiceConnection } from './runtime/opencode-service-connection';
import { WorkspaceRegistry } from './runtime/workspace-registry';

async function start(): Promise<void> {
  const secret = Reflect.get(process.env, 'FORGELANE_HOST_TOKEN') as string | undefined;
  const workspacesJson = Reflect.get(process.env, 'FORGELANE_WORKSPACES') as string | undefined;
  const port = Number(Reflect.get(process.env, 'PORT') ?? 4321);
  const bindAddress = String(Reflect.get(process.env, 'FORGELANE_HOST_BIND') ?? '127.0.0.1');
  if (!secret || secret.length < 32) {
    throw new Error('FORGELANE_HOST_TOKEN must contain at least 32 characters');
  }
  if (!workspacesJson) {
    throw new Error(
      'FORGELANE_WORKSPACES must contain a JSON object of workspace IDs to directories',
    );
  }

  const entries: unknown = JSON.parse(workspacesJson);
  if (typeof entries !== 'object' || entries === null || Array.isArray(entries)) {
    throw new Error('FORGELANE_WORKSPACES must be a JSON object');
  }

  const workspaces = await WorkspaceRegistry.fromEntries(entries as Record<string, string>);
  const configuredUrl = Reflect.get(process.env, 'OPENCODE_BASE_URL') as string | undefined;
  const configuredPassword = Reflect.get(process.env, 'OPENCODE_PASSWORD') as string | undefined;
  if (configuredUrl && !configuredPassword) {
    throw new Error('OPENCODE_BASE_URL requires OPENCODE_PASSWORD');
  }
  const serverUrl = Reflect.get(process.env, 'FORGELANE_SERVER_URL') as string | undefined;
  const serviceConnection = new OpenCodeServiceConnection({
    command: String(Reflect.get(process.env, 'OPENCODE_BIN') ?? 'opencode'),
  });
  const runtime = new OpenCodeRuntime({
    stateStore: new FileHostStateStore(),
    connectService: async () =>
      configuredUrl && configuredPassword
        ? { baseUrl: configuredUrl, password: configuredPassword }
        : serviceConnection.connect(),
    ...(serverUrl ? { eventSink: new HttpHostEventSink({ serverUrl, hostToken: secret }) } : {}),
  });

  const app = await buildHostServer({
    auth: new HostAuth(secret),
    workspaces,
    runtime,
  });

  app.addHook('onClose', async () => {
    await runtime.close();
  });
  await app.listen({ host: bindAddress, port });
  void runtime.initialize().catch((error: unknown) => {
    process.stderr.write(`OpenCode runtime initialization failed: ${String(error)}\n`);
  });
}

start().catch((error: unknown) => {
  process.stderr.write(`${String(error)}\n`);
  process.exitCode = 1;
});
