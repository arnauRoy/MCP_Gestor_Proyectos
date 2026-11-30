/**
 * Enumeraciones de dominio compartidas por todas las capas.
 *
 * Por qué viven aquí y no en `infrastructure/database/schema`:
 * - El dominio no debe depender de Drizzle/PostgreSQL para conocer qué estados
 *   existen.
 * - La capa MCP valida con Zod a partir de estas listas y el esquema Drizzle
 *   construye los `pgEnum` con las mismas, garantizando una única fuente de
 *   verdad.
 *
 * Se declaran `as const` para que TypeScript infiera la unión de literales.
 */

export const ACTOR_TYPES = ['USER', 'AI_AGENT', 'SYSTEM'] as const;

export const PROJECT_STATUSES = ['ACTIVE', 'PAUSED', 'ARCHIVED'] as const;

export const TASK_STATUSES = [
  'BACKLOG',
  'TODO',
  'IN_PROGRESS',
  'BLOCKED',
  'IN_REVIEW',
  'DONE',
  'CANCELLED',
] as const;

export const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;

export type ActorType = (typeof ACTOR_TYPES)[number];
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
export type TaskStatus = (typeof TASK_STATUSES)[number];
export type Priority = (typeof PRIORITIES)[number];
