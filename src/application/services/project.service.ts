import { db } from '../../infrastructure/database/connection.js';
import {
  type NewHistoryEntry,
  type NewProject,
  type Project,
} from '../../infrastructure/database/schema/index.js';
import {
  createProjectRepo,
  findProjectById,
  findProjectByPrefix,
  listActiveProjects,
} from '../../infrastructure/repositories/project.repository.js';
import { NotFoundError, ValidationError } from '../../domain/errors.js';
import type { ActorContext } from '../../domain/types.js';

import {createHistoryRepo} from '../../infrastructure/repositories/history.repository.js'


export async function getProjectById(id: string): Promise<Project> {
  const project = await findProjectById(id);

  if (project === null) {
    throw new NotFoundError(`Proyecto con id: ${id} no encontrado`);
  }

  return project;
}

export async function getProjectByPrefix(keyPrefix: string): Promise<Project> {
 
const project = await findProjectByPrefix(keyPrefix);

  if (project === null) {
    throw new NotFoundError(`Proyecto con prefijo: ${keyPrefix} no encontrado`);
  }

  return project;
}

export async function createProject(
  newProject: NewProject,
  actor: ActorContext,
): Promise<Project> {
  return db.transaction(async (tx) => {//Agrupa todas las operaciones si una falla las cancela
    const normalizedPrefix = newProject.keyPrefix.trim().toUpperCase();

    const duplicated = await findProjectByPrefix(normalizedPrefix, tx);
    if (duplicated !== null) {
      throw new ValidationError(
        `Prefijo: ${normalizedPrefix}, duplicado en proyecto con id: ${duplicated.id}`,
      );
    }

    const created = await createProjectRepo(
      {
        ...newProject,
        keyPrefix: normalizedPrefix,
      },
      tx,
    );
    
    const newHistory: NewHistoryEntry={
      entityType: 'PROJECT',
      entityId: created.id,
      entityKey: created.keyPrefix,
      actorType: actor.actorType,
      clientSource: actor.clientSource,
      modelName: actor.modelName ?? null,
      action: 'CREATED',
      summary: `Proyecto ${created.keyPrefix} (${created.name}) creado`,
    };

    await createHistoryRepo(newHistory,tx)
    

    return created;
  });
}

export async function getActiveProjects(): Promise<Project[]> {
  return listActiveProjects();
}