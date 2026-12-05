import { sql } from 'drizzle-orm';
import { pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { executionStatusEnum } from './enums';
import { tasks } from './tasks';

export const executions = pgTable(
  'executions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    taskId: uuid('task_id')
      .references(() => tasks.id, { onDelete: 'cascade' })
      .notNull(),
    provider: text('provider').notNull(),
    status: executionStatusEnum('status').default('starting').notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (table) => ({
    oneActiveExecutionPerTask: uniqueIndex('executions_one_active_per_task')
      .on(table.taskId)
      .where(sql.raw("status in ('starting', 'running')")),
  }),
);
