export interface ProviderHealth {
  status: 'healthy' | 'unavailable';
  version?: string;
  message?: string;
}
export interface ProviderModel {
  id: string;
  providerId: string;
  name: string;
  enabled: boolean;
  family?: string;
}
export interface ProviderSession {
  id: string;
  title: string;
  directory: string;
}
export type ProviderSessionStatus = 'running' | 'idle';
export interface ProviderMessagePage {
  items: unknown[];
  nextCursor?: string;
}
export interface ProviderPermission {
  id: string;
  sessionId: string;
  action: string;
  resources: string[];
  message?: string;
}
export interface ProviderQuestion {
  id: string;
  sessionId: string;
  title: string;
  fields: unknown[];
  status: 'pending' | 'answered' | 'cancelled';
}
export type ProviderQuestionAnswer = Record<
  string,
  string | number | boolean | ReadonlyArray<string>
>;
export interface ProviderEvent {
  id?: string;
  type: string;
  sessionId?: string;
  occurredAt?: number;
  payload: unknown;
}
export interface AgentProviderCapabilities {
  modelSelection: boolean;
  permissionApproval: boolean;
  structuredQuestions: boolean;
}
export interface AgentProvider {
  readonly id: string;
  readonly capabilities: AgentProviderCapabilities;
  health(): Promise<ProviderHealth>;
  createSession(input: {
    directory: string;
    title: string;
    model?: { providerId: string; modelId: string; variant?: string };
  }): Promise<ProviderSession>;
  resumeSession(input: { sessionId: string }): Promise<ProviderSession>;
  switchModel(input: {
    sessionId: string;
    model: { providerId: string; modelId: string; variant?: string };
  }): Promise<void>;
  sendMessage(input: {
    sessionId: string;
    text: string;
    delivery?: 'steer' | 'queue';
  }): Promise<{ messageId: string }>;
  stopSession(input: { sessionId: string }): Promise<{ stopped: boolean }>;
  getSessionStatus(input: { sessionId: string }): Promise<ProviderSessionStatus>;
  listMessages(input: {
    sessionId: string;
    limit?: number;
    cursor?: string;
  }): Promise<ProviderMessagePage>;
  listModels(input: { directory: string }): Promise<ProviderModel[]>;
  listPermissions(input: { sessionId: string }): Promise<ProviderPermission[]>;
  replyPermission(input: {
    sessionId: string;
    requestId: string;
    decision: 'once' | 'always' | 'reject';
    message?: string;
  }): Promise<void>;
  listQuestions(input: { sessionId: string }): Promise<ProviderQuestion[]>;
  replyQuestion(input: {
    sessionId: string;
    formId: string;
    answer: ProviderQuestionAnswer;
  }): Promise<void>;
  cancelQuestion(input: { sessionId: string; formId: string; message?: string }): Promise<void>;
  subscribeEvents(input?: { signal?: AbortSignal }): AsyncIterable<ProviderEvent>;
  close(): Promise<void>;
}
