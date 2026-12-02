import { db } from '../../infrastructure/database/connection.js';
import {
  type NewHistoryEntry,
  type Project,
  type NewProject,
} from '../../infrastructure/database/schema/index.js';
import {
  createProjectRepo,
  findProjectById,
  findProjectByPrefix,
  findProjects,
  updateWithOptimisticLock,
  softDeleteWithOptimisticLock,
  type ProjectUpdateChanges,
  type ListProjectsFilters,
} from '../../infrastructure/repositories/project.repository.js';
import { NotFoundError, ValidationError, VersionConflictError } from '../../domain/errors.js';
import type { ActorContext } from '../../domain/types.js';

import {createHistoryRepo} from '../../infrastructure/repositories/history.repository.js'
import { isUniqueViolation } from '../../infrastructure/database/errors.js';
import type { DbExecutor } from '../../infrastructure/repositories/types.js';

export type CreateProjectInput = Omit<
  NewProject,
  'id' | 'version' | 'createdAt' | 'updatedAt' | 'deletedAt'
>;

export async function getProjectById(id: string): Promise<Project> {
  const project = await findProjectById(id);

  if (project === null) {
    throw new NotFoundError(`Proyecto con id: ${id} no encontrado`);
  }

  return project;
}

export async function getProjectByPrefix(keyPrefix: string): Promise<Project> {

  const normalizePrefix=keyPrefix.trim().toUpperCase();

const project = await findProjectByPrefix(normalizePrefix);

  if (project === null) {
    throw new NotFoundError(`Proyecto con prefijo: ${normalizePrefix} no encontrado`);
  }

  return project;
}

export async function createProject(
  newProject: CreateProjectInput,
  actor: ActorContext,
): Promise<Project> {
  
  try{
    return await db.transaction(async (tx) => {//Agrupa todas las operaciones si una falla las cancela
      
      const normalizedPrefix = newProject.keyPrefix.trim().toUpperCase();
      const trimmedName = newProject.name.trim();

      if (normalizedPrefix.length === 0 || trimmedName.length === 0) {
        throw new ValidationError(
          'El nombre y el prefijo del proyecto son obligatorios',
        );
      }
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
  }catch(error){
    if (isUniqueViolation(error)) {//comrpueba si el error es por duplicados de Unique
          throw new ValidationError(
            `No se pudo crear el proyecto: la clave de proyecto ya existe ${newProject.keyPrefix} (conflicto de concurrencia al asignar el número)`,
          );
        }

        // Cualquier otro error se propaga tal cual (NotFoundError, fallos de BD…).
        throw error;
  };
}

const MAX_LIST_LIMIT = 100;
const DEFAULT_LIST_LIMIT = 50;

export async function listProjects(
  filter: ListProjectsFilters = {},
): Promise<Project[]> {
  const limit = Math.min(
    Math.max(filter.limit ?? DEFAULT_LIST_LIMIT, 1),
    MAX_LIST_LIMIT,
  );

  return findProjects({ ...filter, limit });
}

export async function updateProject(idOrKey:string,expectedVersion:number,changes:ProjectUpdateChanges, actor:ActorContext):Promise<Project> {

  if (Object.keys(changes).length === 0) {
    throw new ValidationError('Debes indicar al menos un campo para actualizar');
  }

  if (changes.name !== undefined && changes.name.trim().length === 0) {
    throw new ValidationError('El nombre del proyecto no puede estar vacío');
  }

  const normalizedChanges: ProjectUpdateChanges = {
    ...changes,
    ...(changes.name !== undefined ? { name: changes.name.trim() } : {}),
  };

  return db.transaction(async(tx)=>{
    
    const existing= await resolveProject(idOrKey,tx);
    const updatedProject= await updateWithOptimisticLock(existing.id,expectedVersion,normalizedChanges,tx);

    if(!updatedProject){
      const currentProject= await findProjectById(existing.id,tx);
      
      if(!currentProject){

        throw new NotFoundError(`Proyecto con id: ${existing.id} no encontrado`);
      }

      throw new VersionConflictError(`La version: ${expectedVersion} no coincide con la version del proyecto: ${currentProject.version}`);

    }


    const newHistory: NewHistoryEntry={
      entityType: 'PROJECT',
      entityId: updatedProject.id,
      entityKey: updatedProject.keyPrefix,
      actorType: actor.actorType,
      clientSource: actor.clientSource,
      modelName: actor.modelName ?? null,
      action: 'UPDATED',
      summary: `Proyecto ${updatedProject.keyPrefix} (${updatedProject.name}) actualizado`,
    };
    
    await createHistoryRepo(newHistory,tx)


    return updatedProject;
  })
    
}

export async function softDeleteProject(idOrKey:string,expectedVersion:number, actor:ActorContext):Promise<Project> {

  return db.transaction(async (tx)=>{

    const existing= await resolveProject(idOrKey,tx);
    const deletedProject= await softDeleteWithOptimisticLock(existing.id,expectedVersion,tx);

    if(!deletedProject){
      const currentProject= await findProjectById(existing.id,tx);

      if(!currentProject){
        throw new NotFoundError(`Proyecto con id: ${existing.id} no encontrado`);
      }
      
      throw new VersionConflictError(`La version: ${expectedVersion} no coincide con la version del proyecto: ${currentProject.version}`);

    }

    const newHistory: NewHistoryEntry={
      entityType: 'PROJECT',
      entityId: deletedProject.id,
      entityKey: deletedProject.keyPrefix,
      actorType: actor.actorType,
      clientSource: actor.clientSource,
      modelName: actor.modelName ?? null,
      action: 'DELETED',
      summary: `Proyecto ${deletedProject.keyPrefix} (${deletedProject.name}) borrado`,
    };
    
    await createHistoryRepo(newHistory,tx)

    return deletedProject;

  })
  
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function resolveProject(
  idOrPrefix: string,
  tx: DbExecutor,
): Promise<Project> {
  const normalized = idOrPrefix.trim();
  const project = UUID_REGEX.test(normalized)
    ? await findProjectById(normalized, tx)
    : await findProjectByPrefix(normalized.toUpperCase(), tx);

  if (project === null) {
    throw new NotFoundError(`Proyecto no encontrado: ${idOrPrefix}`);
  }

  return project;
}