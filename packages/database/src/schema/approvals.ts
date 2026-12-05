import { jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { approvalKindEnum, approvalStatusEnum } from './enums';
import { agentSessions } from './sessions';

export const approvals = pgTable(
  'approvals',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionId: uuid('session_id')
      .references(() => agentSessions.id, { onDelete: 'cascade' })
      .notNull(),
    providerRequestId: text('provider_request_id').notNull(),
    kind: approvalKindEnum('kind').notNull(),
    title: text('title').notNull(),
    payload: jsonb('payload').$type<unknown>().notNull(),
    status: approvalStatusEnum('status').default('pending').notNull(),
    resolution: jsonb('resolution').$type<unknown>(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  },
  (table) => ({
    sessionRequestUnique: uniqueIndex('approvals_session_request_unique').on(
      table.sessionId,
      table.providerRequestId,
    ),
  }),
);
