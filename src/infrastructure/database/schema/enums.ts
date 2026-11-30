// Enums de PostgreSQL (Fase 1A).
// Se declaran como pgEnum para que drizzle-kit genere CREATE TYPE ... AS ENUM (...)
// y para obtener unión de literales tipada en TypeScript al inferir el esquema.
// Las listas de valores son la fuente de verdad del dominio (`domain/enums.ts`).
import { pgEnum } from 'drizzle-orm/pg-core';
import {
  ACTOR_TYPES,
  PRIORITIES,
  PROJECT_STATUSES,
  TASK_STATUSES,
} from '../../../domain/enums.js';

export const actorTypeEnum = pgEnum('actor_type', ACTOR_TYPES);
export const projectStatusEnum = pgEnum('project_status', PROJECT_STATUSES);
export const taskStatusEnum = pgEnum('task_status', TASK_STATUSES);
export const priorityEnum = pgEnum('priority', PRIORITIES);

// Se reexportan los tipos desde el dominio para no romper `schema/index.ts`.
export type {
  ActorType,
  Priority,
  ProjectStatus,
  TaskStatus,
} from '../../../domain/enums.js';
