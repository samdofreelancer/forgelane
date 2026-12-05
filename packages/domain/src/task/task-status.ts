export const TASK_STATUSES = ['open', 'in_progress', 'review', 'monitoring', 'done'] as const;

export type TaskStatus = (typeof TASK_STATUSES)[number];
