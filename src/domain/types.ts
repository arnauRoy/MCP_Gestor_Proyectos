export const ACTOR_TYPES = ['USER', 'AI_AGENT', 'SYSTEM'] as const;

export type ActorType = (typeof ACTOR_TYPES)[number];

export type ActorContext = {
  actorType: ActorType;
  clientSource: string;
  modelName?: string | null;
};