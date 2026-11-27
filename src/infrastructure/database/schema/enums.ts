// Enums de PostgreSQL (Fase 1A).
// Se declaran como pgEnum para que drizzle-kit genere CREATE TYPE ... AS ENUM (...)
// y para obtener unión de literales tipada en TypeScript al inferir el esquema.
import { pgEnum } from 'drizzle-orm/pg-core';
import { ACTOR_TYPES } from '../../../domain/types.js';

export const actorTypeEnum = pgEnum('actor_type', ACTOR_TYPES);
export const projectStatusEnum = pgEnum('project_status', [
  'ACTIVE',
  'PAUSED',
  'ARCHIVED',
]);

export const taskStatusEnum = pgEnum('task_status', [
  'BACKLOG',
  'TODO',
  'IN_PROGRESS',
  'BLOCKED',
  'IN_REVIEW',
  'DONE',
  'CANCELLED',
]);

export const priorityEnum = pgEnum('priority', [
  'LOW',
  'MEDIUM',
  'HIGH',
  'URGENT',
]);


export type ProjectStatus = (typeof projectStatusEnum.enumValues)[number];
export type TaskStatus = (typeof taskStatusEnum.enumValues)[number];
export type Priority = (typeof priorityEnum.enumValues)[number];
export type ActorType = (typeof actorTypeEnum.enumValues)[number];
