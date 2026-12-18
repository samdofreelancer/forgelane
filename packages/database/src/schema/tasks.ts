import { date, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { taskStatusEnum } from './enums';
import { projects } from './projects';

export const tasks = pgTable('tasks', {
  id: uuid('id').defaultRandom().primaryKey(),
  projectId: uuid('project_id')
    .references(() => projects.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  description: text('description'),
  checklist: jsonb('checklist')
    .$type<Array<{ id: string; text: string; completed: boolean }>>()
    .default([])
    .notNull(),
  dueDate: date('due_date'),
  status: taskStatusEnum('status').default('open').notNull(),
  currentExecutionId: uuid('current_execution_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});
