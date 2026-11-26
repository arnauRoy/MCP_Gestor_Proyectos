import { jsonb, index, pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { actorTypeEnum } from './enums.js';

/**
 * history (auditoría)
 *
 * SQL equivalente (resumen):
 *   CREATE TABLE "history" (
 *     "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 *     "entity_type" varchar(32) NOT NULL,
 *     "entity_id" uuid NOT NULL,
 *     "entity_key" varchar(32),
 *     "actor_type" actor_type NOT NULL,
 *     "client_source" varchar(50) NOT NULL,
 *     "model_name" varchar(100),
 *     "action" varchar(32) NOT NULL,
 *     "summary" text,
 *     "diff_json" jsonb,
 *     "created_at" timestamptz NOT NULL DEFAULT now()
 *   );
 *   CREATE INDEX "history_entity_idx" ON "history" ("entity_type","entity_id");
 *   CREATE INDEX "history_created_at_idx" ON "history" ("created_at");
 *
 * Relación polimórfica (entity_type + entity_id): por eso NO hay FK; el
 * documento §5.4 la define así y permite auditar entidades de la Fase 1B sin
 * migrar el esquema. `entity_type` se deja como varchar (no enum) por la misma
 * razón: añadir TEMA/FEATURE/FIX no debe requerir ALTER TYPE.
 *
 * Se escribe SIEMPRE en la misma transacción que el cambio auditado:
 * si falla el insert de history, el cambio de negocio se revierte.
 */
export const history = pgTable(
  'history',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    entityType: varchar('entity_type', { length: 32 }).notNull(),
    entityId: uuid('entity_id').notNull(),
    entityKey: varchar('entity_key', { length: 32 }),
    actorType: actorTypeEnum('actor_type').notNull(),
    clientSource: varchar('client_source', { length: 50 }).notNull(),
    modelName: varchar('model_name', { length: 100 }),
    action: varchar('action', { length: 32 }).notNull(),
    summary: text('summary'),
    diffJson: jsonb('diff_json').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('history_entity_idx').on(table.entityType, table.entityId),
    // Línea de tiempo global / "cambios recientes".
    index('history_created_at_idx').on(table.createdAt),
  ],
);

export type HistoryEntry = typeof history.$inferSelect;
export type NewHistoryEntry = typeof history.$inferInsert;
