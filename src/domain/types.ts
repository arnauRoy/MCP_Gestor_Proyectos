import type { ActorType } from "../infrastructure/database/schema/enums.js";

export type ActorContext = {
  actorType: ActorType;
  clientSource: string;
  modelName?: string | null;
};
