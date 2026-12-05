import { pgEnum } from 'drizzle-orm/pg-core';

export const taskStatusEnum = pgEnum('task_status', [
  'open',
  'in_progress',
  'review',
  'monitoring',
  'done',
]);

export const executionStatusEnum = pgEnum('execution_status', [
  'starting',
  'running',
  'completed',
  'failed',
  'stopped',
]);

export const approvalKindEnum = pgEnum('approval_kind', ['permission', 'decision']);
export const approvalStatusEnum = pgEnum('approval_status', [
  'pending',
  'approved',
  'denied',
  'answered',
  'stale',
]);
