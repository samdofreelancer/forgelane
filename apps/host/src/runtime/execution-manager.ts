import type { AgentProvider } from '@forgelane/agent-core';
import type { HostCommand } from '@forgelane/contracts';

export class UnsupportedProviderCapabilityError extends Error {
  constructor(capability: string) {
    super(`OpenCode provider does not support ${capability}`);
    this.name = 'UnsupportedProviderCapabilityError';
  }
}

export class ExecutionManager {
  constructor(private readonly provider: AgentProvider) {}

  async listModels(directory: string) {
    return this.provider.listModels({ directory });
  }

  async listPendingApprovals(sessionId: string) {
    const [permissions, questions] = await Promise.all([
      this.provider.listPermissions({ sessionId }),
      this.provider.listQuestions({ sessionId }),
    ]);
    return {
      permissions,
      questions: questions.filter((question) => question.status === 'pending'),
      status: await this.provider.getSessionStatus({ sessionId }),
    };
  }

  async execute(command: HostCommand, directory: string): Promise<unknown> {
    switch (command.type) {
      case 'create_execution': {
        const session = await this.provider.createSession({
          directory,
          title: command.title,
          ...(command.model
            ? {
                model: {
                  providerId: command.model.providerId,
                  modelId: command.model.modelId,
                  ...(command.model.variant ? { variant: command.model.variant } : {}),
                },
              }
            : {}),
        });
        return { executionId: command.executionId, sessionId: session.id };
      }
      case 'resume_session':
        return this.provider.resumeSession({ sessionId: command.sessionId });
      case 'send_message':
        if (command.model) {
          await this.provider.switchModel({
            sessionId: command.sessionId,
            model: {
              providerId: command.model.providerId,
              modelId: command.model.modelId,
              ...(command.model.variant ? { variant: command.model.variant } : {}),
            },
          });
        }
        return this.provider.sendMessage({
          sessionId: command.sessionId,
          text: command.text,
          ...(command.delivery ? { delivery: command.delivery } : {}),
        });
      case 'stop_session':
        return this.provider.stopSession({ sessionId: command.sessionId });
      case 'resolve_approval':
        if (command.kind === 'permission') {
          if (!this.provider.capabilities.permissionApproval) {
            throw new UnsupportedProviderCapabilityError('permission approvals');
          }
          return this.provider.replyPermission({
            sessionId: command.sessionId,
            requestId: command.requestId,
            decision: command.decision,
            ...(command.message ? { message: command.message } : {}),
          });
        }
        if (!this.provider.capabilities.structuredQuestions) {
          throw new UnsupportedProviderCapabilityError('structured questions');
        }
        return this.provider.replyQuestion({
          sessionId: command.sessionId,
          formId: command.requestId,
          answer: command.answer,
        });
    }
  }
}
