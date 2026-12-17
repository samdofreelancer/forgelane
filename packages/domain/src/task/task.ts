import type { TaskStatus } from './task-status';
import type { ProjectLabel } from '../project/project-label';

export interface TaskChecklistItem {
  id: string;
  text: string;
  completed: boolean;
}

export interface Task {
  id: string;
  projectId: string;
  title: string;
  description: string | null;
  checklist?: TaskChecklistItem[];
  labels: ProjectLabel[];
  dueDate: string | null;
  status: TaskStatus;
  currentExecutionId: string | null;
  createdAt: Date;
  updatedAt: Date;
}
