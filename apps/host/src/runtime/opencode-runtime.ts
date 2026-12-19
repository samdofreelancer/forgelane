import type { AgentProvider } from '@forgelane/agent-core';
import type { HostCommand, OpenCodeConnectionStatus } from '@forgelane/contracts';
import { OpenCodeProvider } from '@forgelane/opencode-adapter';
import type { HostEventSink } from './event-forwarder';
import { ProviderEventForwarder } from './event-forwarder';
import { ExecutionManager } from './execution-manager';
import type { HostStateStore } from './host-state-store';
import type { OpenCodeConnection } from './opencode-service-connection';

export class OpenCodeRuntimeError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'OpenCodeRuntimeError';
  }
}

export interface OpenCodeRuntimeOptions {
  stateStore: HostStateStore;
  connectService: () => Promise<OpenCodeConnection>;
  eventSink?: HostEventSink;
  createProvider?: (connection: OpenCodeConnection) => AgentProvider;
}

const unavailableMessage =
  'Could not connect to OpenCode. Check that the configured service is available, then retry.';

export class OpenCodeRuntime {
  private readonly createProvider: (connection: OpenCodeConnection) => AgentProvider;
  private operation: Promise<void> = Promise.resolve();
  private autoConnect: boolean | null = null;
  private state: OpenCodeConnectionStatus['state'] = 'initializing';
  private version: string | undefined;
  private provider: AgentProvider | undefined;
  private executionManager: ExecutionManager | undefined;
  private eventForwarder: ProviderEventForwarder | undefined;
  private forwarding: Promise<void> | undefined;
  private message: string | undefined;

  constructor(private readonly options: OpenCodeRuntimeOptions) {
    this.createProvider =
      options.createProvider ?? ((connection) => OpenCodeProvider.connect(connection));
  }

  async initialize(): Promise<OpenCodeConnectionStatus> {
    return this.exclusive(async () => {
      try {
        this.autoConnect = await this.options.stateStore.loadAutoConnect();
      } catch {
        this.state = 'error';
        this.message = 'Could not read Agent Host connection settings.';
        return this.toStatus();
      }

      this.state = 'disconnected';
      if (this.autoConnect) {
        try {
          await this.connectUnlocked();
        } catch {
          this.state = 'error';
          this.message = unavailableMessage;
        }
      }
      return this.toStatus();
    });
  }

  async getStatus(): Promise<OpenCodeConnectionStatus> {
    const provider = this.provider;
    if (provider && this.state === 'connected') {
      try {
        const health = await provider.health();
        if (this.provider !== provider) return this.toStatus();
        if (health.status === 'healthy') {
          this.version = health.version;
          this.message = undefined;
        } else {
          this.state = 'error';
          this.version = undefined;
          this.message = unavailableMessage;
        }
      } catch {
        if (this.provider === provider) {
          this.state = 'error';
          this.version = undefined;
          this.message = unavailableMessage;
        }
      }
    }
    return this.toStatus();
  }

  async connect(): Promise<OpenCodeConnectionStatus> {
    return this.exclusive(async () => {
      await this.connectUnlocked();
      return this.toStatus();
    });
  }

  async setAutoConnect(enabled: boolean): Promise<OpenCodeConnectionStatus> {
    return this.exclusive(async () => {
      if (enabled) {
        await this.options.stateStore.saveAutoConnect(true);
        this.autoConnect = true;
        try {
          await this.connectUnlocked();
        } catch (error) {
          if (!(error instanceof OpenCodeRuntimeError)) throw error;
        }
      } else {
        await this.disconnectUnlocked();
      }
      return this.toStatus();
    });
  }

  async disconnect(): Promise<OpenCodeConnectionStatus> {
    return this.exclusive(async () => {
      await this.disconnectUnlocked();
      return this.toStatus();
    });
  }

  async listModels(directory: string) {
    return this.withExecutionManager((manager) => manager.listModels(directory));
  }

  async listPendingApprovals(sessionId: string) {
    return this.withExecutionManager((manager) => manager.listPendingApprovals(sessionId));
  }

  async execute(command: HostCommand, directory: string) {
    return this.withExecutionManager((manager) => manager.execute(command, directory));
  }

  async close(): Promise<void> {
    await this.exclusive(async () => {
      await this.disposeProvider();
      this.state = 'disconnected';
    });
  }

  private async connectUnlocked(): Promise<void> {
    if (this.provider) {
      const currentHealth = await this.provider.health();
      if (currentHealth.status === 'healthy') {
        this.state = 'connected';
        this.version = currentHealth.version;
        this.message = undefined;
        return;
      }
      await this.disposeProvider();
    }

    this.state = 'connecting';
    this.message = undefined;
    let provider: AgentProvider | undefined;
    try {
      const connection = await this.options.connectService();
      provider = this.createProvider(connection);
      const health = await provider.health();
      if (health.status !== 'healthy') throw new Error('OpenCode health check failed');

      this.provider = provider;
      this.executionManager = new ExecutionManager(provider);
      this.version = health.version;
      this.state = 'connected';
      this.message = undefined;
      this.startEventForwarder(provider);
    } catch (error) {
      await provider?.close();
      this.provider = undefined;
      this.executionManager = undefined;
      this.version = undefined;
      this.state = 'error';
      this.message = unavailableMessage;
      throw new OpenCodeRuntimeError(502, 'opencode_unavailable', unavailableMessage, {
        cause: error,
      });
    }
  }

  private async disconnectUnlocked(): Promise<void> {
    await this.options.stateStore.saveAutoConnect(false);
    this.autoConnect = false;
    this.state = 'disconnecting';
    try {
      await this.disposeProvider();
      this.state = 'disconnected';
      this.message = undefined;
    } catch (error) {
      this.state = 'error';
      this.message = 'Could not fully disconnect from OpenCode. Retry or restart Agent Host.';
      throw new OpenCodeRuntimeError(502, 'opencode_disconnect_failed', this.message, {
        cause: error,
      });
    }
  }

  private async disposeProvider(): Promise<void> {
    this.eventForwarder?.stop();
    await this.forwarding;
    this.eventForwarder = undefined;
    this.forwarding = undefined;

    const provider = this.provider;
    this.provider = undefined;
    this.executionManager = undefined;
    this.version = undefined;
    if (provider) await provider.close();
  }

  private startEventForwarder(provider: AgentProvider): void {
    if (!this.options.eventSink) return;
    const forwarder = new ProviderEventForwarder(provider, this.options.eventSink);
    this.eventForwarder = forwarder;
    this.forwarding = forwarder.run().catch((error: unknown) => {
      process.stderr.write(`Host event forwarding stopped: ${String(error)}\n`);
    });
  }

  private async withExecutionManager<T>(
    operation: (manager: ExecutionManager) => Promise<T>,
  ): Promise<T> {
    return this.exclusive(async () => {
      const manager = this.executionManager;
      if (!manager) {
        throw new OpenCodeRuntimeError(
          503,
          'opencode_disconnected',
          'OpenCode is not connected. Connect OpenCode and retry.',
        );
      }
      return operation(manager);
    });
  }

  private async exclusive<T>(callback: () => Promise<T>): Promise<T> {
    const previous = this.operation;
    let release!: () => void;
    this.operation = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await callback();
    } finally {
      release();
    }
  }

  private toStatus(): OpenCodeConnectionStatus {
    return {
      state: this.state,
      autoConnect: this.autoConnect,
      ...(this.version ? { version: this.version } : {}),
      ...(this.message ? { message: this.message } : {}),
    };
  }
}
