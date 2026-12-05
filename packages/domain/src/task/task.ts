import type { TaskStatus } from './task-status';

export interface Task {
  id: string;
  projectId: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  currentExecutionId: string | null;
  createdAt: Date;
  updatedAt: Date;
}
