import {
  createProjectSchema,
  createTaskSchema,
  openCodeConnectionStatusSchema,
  projectLabelSchema,
  projectSchema,
  taskSchema,
} from '@forgelane/contracts';
import { z } from 'zod';
export type Project = z.infer<typeof projectSchema>;
export type Task = z.infer<typeof taskSchema>;
export type TaskChecklistItem = Task['checklist'][number];
export type ProjectLabel = z.infer<typeof projectLabelSchema>;
export interface ProviderModel {
  id: string;
  providerId: string;
  name: string;
  enabled: boolean;
  family?: string;
}
export type OpenCodeConnectionStatus = z.infer<typeof openCodeConnectionStatusSchema>;
export interface Workspace {
  workspaceId: string;
}
export interface SessionContext {
  session: { id: string; title: string; provider: string };
  execution: { id: string; status: string; startedAt?: string | null; finishedAt?: string | null };
  task: Task;
}
export interface ActionRequiredItem {
  id: string;
  sessionId: string;
  sessionTitle: string;
  kind: 'permission' | 'decision';
  title: string;
  payload: unknown;
  createdAt: string;
}
export interface ApprovalItem {
  id: string;
  kind: 'permission' | 'decision';
  title: string;
  payload: unknown;
  createdAt: string;
}
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { ...(init?.body ? { 'content-type': 'application/json' } : {}), ...init?.headers },
    credentials: 'same-origin',
  });
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null);
    const message =
      typeof payload === 'object' && payload !== null && 'message' in payload
        ? String(payload.message)
        : typeof payload === 'object' && payload !== null && 'error' in payload
          ? String(payload.error)
          : `Request failed with status ${response.status}`;
    throw new ApiError(message, response.status);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}
export const apiClient = {
  async listProjects(): Promise<Project[]> {
    return z.array(projectSchema).parse(await request<unknown>('/api/projects'));
  },
  async listWorkspaces(): Promise<Workspace[]> {
    return request<Workspace[]>('/api/workspaces');
  },
  async getOpenCodeStatus(): Promise<OpenCodeConnectionStatus> {
    return openCodeConnectionStatusSchema.parse(
      await request<unknown>('/api/integrations/opencode'),
    );
  },
  async connectOpenCode(): Promise<OpenCodeConnectionStatus> {
    return openCodeConnectionStatusSchema.parse(
      await request<unknown>('/api/integrations/opencode/connect', { method: 'POST' }),
    );
  },
  async disconnectOpenCode(): Promise<OpenCodeConnectionStatus> {
    return openCodeConnectionStatusSchema.parse(
      await request<unknown>('/api/integrations/opencode/disconnect', { method: 'POST' }),
    );
  },
  async setOpenCodeAutoConnect(enabled: boolean): Promise<OpenCodeConnectionStatus> {
    return openCodeConnectionStatusSchema.parse(
      await request<unknown>('/api/integrations/opencode/auto-connect', {
        method: 'PUT',
        body: JSON.stringify({ enabled }),
      }),
    );
  },
  async createProject(input: { name: string; workspaceId?: string | null }): Promise<Project> {
    const body = createProjectSchema.parse(input);
    return projectSchema.parse(
      await request<unknown>('/api/projects', { method: 'POST', body: JSON.stringify(body) }),
    );
  },
  async deleteProject(projectId: string): Promise<void> {
    await request<void>(`/api/projects/${projectId}`, { method: 'DELETE' });
  },
  async listTasks(projectId: string): Promise<Task[]> {
    return z.array(taskSchema).parse(await request<unknown>(`/api/projects/${projectId}/tasks`));
  },
  async createTask(
    projectId: string,
    input: { title: string; description?: string },
  ): Promise<Task> {
    const body = createTaskSchema.parse(input);
    return taskSchema.parse(
      await request<unknown>(`/api/projects/${projectId}/tasks`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    );
  },
  async getTask(taskId: string): Promise<Task> {
    return taskSchema.parse(await request<unknown>(`/api/tasks/${taskId}`));
  },
  async updateTask(
    taskId: string,
    input: Partial<Pick<Task, 'title' | 'description' | 'checklist' | 'dueDate'>> & {
      labelIds?: string[];
    },
  ): Promise<Task> {
    return taskSchema.parse(
      await request<unknown>(`/api/tasks/${taskId}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),
    );
  },
  async listProjectLabels(projectId: string): Promise<ProjectLabel[]> {
    return z
      .array(projectLabelSchema)
      .parse(await request<unknown>(`/api/projects/${projectId}/labels`));
  },
  async createProjectLabel(
    projectId: string,
    input: { name: string; color: string },
  ): Promise<ProjectLabel> {
    return projectLabelSchema.parse(
      await request<unknown>(`/api/projects/${projectId}/labels`, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    );
  },
  async updateProjectLabel(
    projectId: string,
    labelId: string,
    input: { name?: string; color?: string },
  ): Promise<ProjectLabel> {
    return projectLabelSchema.parse(
      await request<unknown>(`/api/projects/${projectId}/labels/${labelId}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),
    );
  },
  async deleteProjectLabel(projectId: string, labelId: string): Promise<void> {
    await request<void>(`/api/projects/${projectId}/labels/${labelId}`, { method: 'DELETE' });
  },
  async listModels(taskId: string): Promise<ProviderModel[]> {
    return request<ProviderModel[]>(`/api/tasks/${taskId}/models`);
  },
  async getTaskSession(
    taskId: string,
  ): Promise<{ session: { id: string; title: string }; execution: { status: string } } | null> {
    return request(`/api/tasks/${taskId}/session`);
  },
  async startExecution(
    taskId: string,
    model?: { providerId: string; modelId: string; variant?: string },
  ) {
    return request<{ session: { id: string } | null; alreadyRunning: boolean }>(
      `/api/tasks/${taskId}/executions`,
      { method: 'POST', body: JSON.stringify(model ? { model } : {}) },
    );
  },
  async getSessionContext(sessionId: string): Promise<SessionContext> {
    return request<SessionContext>(`/api/sessions/${sessionId}`);
  },
  async sendMessage(
    sessionId: string,
    text: string,
    model?: { providerId: string; modelId: string; variant?: string },
  ) {
    return request<{ messageId: string }>(`/api/sessions/${sessionId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ text, ...(model ? { model } : {}) }),
    });
  },
  async stopSession(sessionId: string) {
    return request<{ stopped: boolean }>(`/api/sessions/${sessionId}/stop`, { method: 'POST' });
  },
  async listActionRequired(): Promise<ActionRequiredItem[]> {
    return request<ActionRequiredItem[]>('/api/action-required');
  },
  async listSessionApprovals(sessionId: string): Promise<ApprovalItem[]> {
    return request<ApprovalItem[]>(`/api/sessions/${sessionId}/approvals`);
  },
  async resolveApproval(approvalId: string, resolution: unknown) {
    return request<{ alreadyResolved: boolean }>(`/api/approvals/${approvalId}/resolve`, {
      method: 'POST',
      body: JSON.stringify(resolution),
    });
  },
  async approveReview(taskId: string) {
    return taskSchema.parse(
      await request<unknown>(`/api/tasks/${taskId}/review/approve`, { method: 'POST' }),
    );
  },
  async transitionTask(
    taskId: string,
    command: 'reopen_task' | 'manual_move',
    targetStatus?: Task['status'],
  ) {
    return taskSchema.parse(
      await request<unknown>(`/api/tasks/${taskId}/transitions`, {
        method: 'POST',
        body: JSON.stringify({ command, ...(targetStatus ? { targetStatus } : {}) }),
      }),
    );
  },
  async requestChanges(
    taskId: string,
    feedback: string,
    model?: { providerId: string; modelId: string },
  ) {
    return request<{ session: { id: string } | null; alreadyRunning: boolean }>(
      `/api/tasks/${taskId}/review/request-changes`,
      { method: 'POST', body: JSON.stringify({ feedback, ...(model ? { model } : {}) }) },
    );
  },
};
