import { sql } from 'drizzle-orm';
import {
  customType,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { priorityEnum, taskStatusEnum } from './enums.js';
import { projects } from './projects.js';

/**
 * Drizzle no trae un tipo `tsvector` nativo: lo declaramos con customType.
 * `data` es el tipo que ve TypeScript (string) y `dataType` el tipo real en PG.
 */
const tsvector = customType<{ data: string; driverData: string }>({
  dataType() {
    return 'tsvector';
  },
});

/**
 * tasks
 *
 * SQL equivalente (resumen):
 *   CREATE TABLE "tasks" (
 *     "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 *     "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE RESTRICT,
 *     "short_key" varchar(32) NOT NULL,
 *     "task_number" integer NOT NULL,
 *     ...
 *     "search_vector" tsvector
 *       GENERATED ALWAYS AS (to_tsvector('spanish', coalesce(title,'') || ' ' || coalesce(description,''))) STORED,
 *     CONSTRAINT "tasks_short_key_unique" UNIQUE("short_key")
 *   );
 *   CREATE UNIQUE INDEX "tasks_project_task_number_uq" ON "tasks" ("project_id","task_number");
 *   CREATE INDEX "tasks_search_vector_idx" ON "tasks" USING gin ("search_vector");
 *
 * `task_number` es el secuencial por proyecto; `short_key` (`MCP-12`) se
 * construye en la capa de aplicación dentro de la misma transacción que crea
 * la tarea. El índice único (project_id, task_number) es la garantía final
 * contra duplicados por concurrencia.
 */
export const tasks = pgTable(
  'tasks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    shortKey: varchar('short_key', { length: 32 }).notNull().unique(),
    taskNumber: integer('task_number').notNull(),
    title: varchar('title', { length: 300 }).notNull(),
    description: text('description'),
    status: taskStatusEnum('status').notNull().default('BACKLOG'),
    priority: priorityEnum('priority').notNull().default('MEDIUM'),
    handoffNote: text('handoff_note'),
    assignedTo: varchar('assigned_to', { length: 100 }),
    source: varchar('source', { length: 50 }).notNull(),
    estimatedHours: numeric('estimated_hours', { precision: 6, scale: 2 }),
    dueDate: timestamp('due_date', { withTimezone: true, mode: 'date' }),
    completedAt: timestamp('completed_at', { withTimezone: true, mode: 'date' }),
    version: integer('version').notNull().default(1),
    // Columna generada en PostgreSQL (STORED). No se inserta ni actualiza nunca
    // desde la aplicación. Se usa la configuración 'spanish' explícita porque la
    // variante de un argumento depende de default_text_search_config y no es
    // IMMUTABLE; la de dos argumentos sí lo es y puede usarse en GENERATED.
    searchVector: tsvector('search_vector').generatedAlwaysAs(
      sql`to_tsvector('spanish', coalesce(title, '') || ' ' || coalesce(description, ''))`,
    ),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' }),
  },
  (table) => [
    uniqueIndex('tasks_project_task_number_uq').on(table.projectId, table.taskNumber),
    index('tasks_search_vector_idx').using('gin', table.searchVector),
    // Filtros habituales: tareas de un proyecto por estado/prioridad.
    index('tasks_project_status_priority_idx').on(
      table.projectId,
      table.status,
      table.priority,
    ),
    // Búsqueda por short_key ya cubierta por el UNIQUE; listados por estado global.
    index('tasks_status_due_date_idx')
      .on(table.status, table.dueDate)
      .where(sql`${table.deletedAt} is null`),
  ],
);

export type Task = typeof tasks.$inferSelect;
export type NewTask = typeof tasks.$inferInsert;
