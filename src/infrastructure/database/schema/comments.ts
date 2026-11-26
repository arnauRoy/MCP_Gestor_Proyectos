import { index, pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { tasks } from './tasks.js';

/**
 * comments
 *
 * SQL equivalente (resumen):
 *   CREATE TABLE "comments" (
 *     "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 *     "task_id" uuid NOT NULL REFERENCES "tasks"("id") ON DELETE CASCADE,
 *     "author" varchar(100) NOT NULL,
 *     "body" text NOT NULL,
 *     "created_at" timestamptz NOT NULL DEFAULT now(),
 *     "updated_at" timestamptz NOT NULL DEFAULT now(),
 *     "deleted_at" timestamptz
 *   );
 *
 * Sin `version`: un comentario es inmutable salvo corrección puntual; el control
 * de concurrencia optimista solo se exige en projects/tasks (documento §5.2).
 * `ON DELETE CASCADE` solo se activa con un borrado físico real, que la
 * aplicación no realiza (siempre `deleted_at`).
 */
export const comments = pgTable(
  'comments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    author: varchar('author', { length: 100 }).notNull(),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' }),
  },
  (table) => [index('comments_task_created_idx').on(table.taskId, table.createdAt)],
);

export type Comment = typeof comments.$inferSelect;
export type NewComment = typeof comments.$inferInsert;
