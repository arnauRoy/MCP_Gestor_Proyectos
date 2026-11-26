import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { projectStatusEnum } from './enums.js';

/**
 * projects
 *
 * SQL equivalente (resumen):
 *   CREATE TABLE "projects" (
 *     "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 *     "key_prefix" varchar(8) NOT NULL,
 *     "name" varchar(200) NOT NULL,
 *     "description" text,
 *     "status" project_status NOT NULL DEFAULT 'ACTIVE',
 *     "created_at" timestamptz NOT NULL DEFAULT now(),
 *     "updated_at" timestamptz NOT NULL DEFAULT now(),
 *     "deleted_at" timestamptz,
 *     "version" integer NOT NULL DEFAULT 1,
 *     CONSTRAINT "projects_key_prefix_unique" UNIQUE("key_prefix")
 *   );
 *
 * `version` + `deleted_at` implementan concurrencia optimista y borrado lógico.
 * El UUID se genera con `gen_random_uuid()` (v4 nativa en PostgreSQL 13+).
 */
export const projects = pgTable(
  'projects',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    keyPrefix: varchar('key_prefix', { length: 8 }).notNull().unique(),
    name: varchar('name', { length: 200 }).notNull(),
    description: text('description'),
    status: projectStatusEnum('status').notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' }),
    version: integer('version').notNull().default(1),
  },
  (table) => [
    // Índice parcial: los listados normales filtran status y deleted_at IS NULL.
    index('projects_active_status_idx')
      .on(table.status)
      .where(sql`${table.deletedAt} is null`),
  ],
);

export type Project = typeof projects.$inferSelect;
export type NewProject = typeof projects.$inferInsert;
