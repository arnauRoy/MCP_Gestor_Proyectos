import type { ActorType } from './enums.js';

// Se reexportan para no romper los imports existentes que esperaban
// `ACTOR_TYPES`/`ActorType` en este módulo (p. ej. `schema/enums.ts`).
export { ACTOR_TYPES } from './enums.js';
export type { ActorType } from './enums.js';

export type ActorContext = {
  actorType: ActorType;
  clientSource: string;
  modelName?: string | null;
};
