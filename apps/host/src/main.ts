import { OpenCodeProvider } from '@forgelane/opencode-adapter';
import { HostAuth } from './host-auth';
import { buildHostServer } from './host-server';
import { HttpHostEventSink, ProviderEventForwarder } from './runtime/event-forwarder';
import { ExecutionManager } from './runtime/execution-manager';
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
  const connection =
    configuredUrl && configuredPassword
      ? { baseUrl: configuredUrl, password: configuredPassword }
      : await new OpenCodeServiceConnection({
          command: String(Reflect.get(process.env, 'OPENCODE_BIN') ?? 'opencode'),
        }).connect();

  const provider = OpenCodeProvider.connect(connection);
  const executionManager = new ExecutionManager(provider);
  const serverUrl = Reflect.get(process.env, 'FORGELANE_SERVER_URL') as string | undefined;
  const eventForwarder = serverUrl
    ? new ProviderEventForwarder(provider, new HttpHostEventSink({ serverUrl, hostToken: secret }))
    : undefined;
  const forwarding = eventForwarder?.run().catch((error: unknown) => {
    process.stderr.write(`Host event forwarding stopped: ${String(error)}\n`);
  });

  const app = await buildHostServer({
    auth: new HostAuth(secret),
    workspaces,
    executionManager,
  });

  app.addHook('onClose', async () => {
    eventForwarder?.stop();
    await forwarding;
    await provider.close();
  });
  await app.listen({ host: bindAddress, port });
}

start().catch((error: unknown) => {
  process.stderr.write(`${String(error)}\n`);
  process.exitCode = 1;
});
