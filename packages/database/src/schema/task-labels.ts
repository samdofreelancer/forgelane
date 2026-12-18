import { pgTable, primaryKey, uuid } from 'drizzle-orm/pg-core';
import { projectLabels } from './project-labels';
import { tasks } from './tasks';

export const taskLabels = pgTable(
  'task_labels',
  {
    taskId: uuid('task_id')
      .references(() => tasks.id, { onDelete: 'cascade' })
      .notNull(),
    labelId: uuid('label_id')
      .references(() => projectLabels.id, { onDelete: 'cascade' })
      .notNull(),
  },
  (table) => [primaryKey({ columns: [table.taskId, table.labelId] })],
);
