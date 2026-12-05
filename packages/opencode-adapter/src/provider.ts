import { Buffer } from 'node:buffer';
import type { AgentProvider, ProviderEvent, ProviderQuestionAnswer } from '@forgelane/agent-core';
import { OpenCode, type OpenCodeClient } from '@opencode/client';
import { mapOpenCodeEvent } from './event-mapper';

export interface OpenCodeProviderOptions {
  baseUrl: string;
  password: string;
}

export class OpenCodeProvider implements AgentProvider {
  readonly id = 'opencode';
  readonly capabilities = {
    modelSelection: true,
    permissionApproval: true,
    structuredQuestions: true,
  } as const;

  private readonly closeController = new AbortController();
  constructor(private readonly client: OpenCodeClient) {}

  static connect(options: OpenCodeProviderOptions): OpenCodeProvider {
    const authorization = `Basic ${Buffer.from(`opencode:${options.password}`).toString('base64')}`;
    const client = OpenCode.make({ baseUrl: options.baseUrl, headers: { authorization } });
    return new OpenCodeProvider(client);
  }
  async health() {
    try {
      const info = await this.client.server.info();
      return { status: 'healthy' as const, version: info.version };
    } catch (error) {
      return {
        status: 'unavailable' as const,
        message: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async createSession(input: {
    directory: string;
    title: string;
    model?: { providerId: string; modelId: string; variant?: string };
  }) {
    const session = await this.client.session.create({
      location: { directory: input.directory },
      title: input.title,
      ...(input.model
        ? {
            model: {
              providerID: input.model.providerId,
              id: input.model.modelId,
              ...(input.model.variant ? { variant: input.model.variant } : {}),
            },
          }
        : {}),
    });
    return {
      id: session.id,
      title: session.title ?? input.title,
      directory: session.location.directory,
    };
  }

  async resumeSession(input: { sessionId: string }) {
    const session = await this.client.session.get({ sessionID: input.sessionId });
    return {
      id: session.id,
      title: session.title ?? session.id,
      directory: session.location.directory,
    };
  }

  async switchModel(input: {
    sessionId: string;
    model: { providerId: string; modelId: string; variant?: string };
  }): Promise<void> {
    await this.client.session.switchModel({
      sessionID: input.sessionId,
      model: {
        providerID: input.model.providerId,
        id: input.model.modelId,
        ...(input.model.variant ? { variant: input.model.variant } : {}),
      },
    });
  }
  async sendMessage(input: { sessionId: string; text: string; delivery?: 'steer' | 'queue' }) {
    const result = await this.client.session.prompt({
      sessionID: input.sessionId,
      text: input.text,
      ...(input.delivery ? { delivery: input.delivery } : {}),
    });
    return { messageId: result.id };
  }

  async stopSession(input: { sessionId: string }) {
    const result = await this.client.session.interrupt({ sessionID: input.sessionId });
    return { stopped: result.interrupted };
  }

  async getSessionStatus(input: { sessionId: string }) {
    const active = await this.client.session.active();
    return Object.hasOwn(active, input.sessionId) ? ('running' as const) : ('idle' as const);
  }

  async listMessages(input: { sessionId: string; limit?: number; cursor?: string }) {
    const page = await this.client.message.list({
      sessionID: input.sessionId,
      order: 'asc',
      ...(input.limit ? { limit: input.limit } : {}),
      ...(input.cursor ? { cursor: input.cursor } : {}),
    });
    return {
      items: page.data,
      ...(page.cursor.next ? { nextCursor: page.cursor.next } : {}),
    };
  }

  async listModels(input: { directory: string }) {
    const result = await this.client.model.list({
      location: { directory: input.directory },
    });
    return result.data
      .filter((model) => model.type === 'chat')
      .map((model) => ({
        id: model.modelID,
        providerId: model.providerID,
        name: model.name,
        enabled: model.enabled && model.status === 'active',
        ...(model.family ? { family: model.family } : {}),
      }));
  }

  async listPermissions(input: { sessionId: string }) {
    const requests = await this.client.permission.list({ sessionID: input.sessionId });
    return requests.map((request) => ({
      id: request.id,
      sessionId: request.sessionID,
      action: request.action,
      resources: request.resources,
      ...(request.message ? { message: request.message } : {}),
    }));
  }

  async replyPermission(input: {
    sessionId: string;
    requestId: string;
    decision: 'once' | 'always' | 'reject';
    message?: string;
  }): Promise<void> {
    await this.client.permission.reply({
      sessionID: input.sessionId,
      requestID: input.requestId,
      decision: input.decision,
      ...(input.message ? { message: input.message } : {}),
    });
  }

  async listQuestions(input: { sessionId: string }) {
    const forms = await this.client.session.form.list({ sessionID: input.sessionId });
    const details = await Promise.all(
      forms.map((form) =>
        this.client.session.form.get({ sessionID: input.sessionId, formID: form.id }),
      ),
    );
    return details.map((form) => ({
      id: form.id,
      sessionId: form.sessionID,
      title: form.title,
      fields: form.fields,
      status: form.state.status,
    }));
  }

  async replyQuestion(input: {
    sessionId: string;
    formId: string;
    answer: ProviderQuestionAnswer;
  }): Promise<void> {
    await this.client.session.form.reply({
      sessionID: input.sessionId,
      formID: input.formId,
      answer: input.answer,
    });
  }

  async cancelQuestion(input: {
    sessionId: string;
    formId: string;
    message?: string;
  }): Promise<void> {
    await this.client.session.form.cancel({
      sessionID: input.sessionId,
      formID: input.formId,
      ...(input.message ? { message: input.message } : {}),
    });
  }

  async *subscribeEvents(input?: { signal?: AbortSignal }): AsyncIterable<ProviderEvent> {
    const signal = input?.signal
      ? AbortSignal.any([input.signal, this.closeController.signal])
      : this.closeController.signal;
    for await (const event of this.client.event.subscribe({ signal })) {
      yield mapOpenCodeEvent(event);
    }
  }

  async close(): Promise<void> {
    this.closeController.abort();
  }
}
