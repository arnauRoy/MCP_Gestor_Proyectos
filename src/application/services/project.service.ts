import { and, asc, count, desc, eq, isNotNull, isNull } from 'drizzle-orm';
import { db } from '../../infrastructure/database/connection.js';
import {
  type HistoryEntry,
  type NewHistoryEntry,
  type Project,
  type NewProject,
} from '../../infrastructure/database/schema/index.js';
import { tasks } from '../../infrastructure/database/schema/index.js';
import { history } from '../../infrastructure/database/schema/index.js';
import {
  createProjectRepo,
  findProjectById,
  findProjectByIdIncludingDeleted,
  findProjectByPrefix,
  findProjectByPrefixIncludingDeleted,
  findProjects,
  restoreWithOptimisticLock,
  updateWithOptimisticLock,
  softDeleteWithOptimisticLock,
  type ProjectUpdateChanges,
  type ListProjectsFilters,
} from '../../infrastructure/repositories/project.repository.js';
import { NotFoundError, ValidationError, VersionConflictError } from '../../domain/errors.js';
import type { ActorContext } from '../../domain/types.js';
import type { TaskStatus } from '../../domain/enums.js';

import { createHistoryRepo } from '../../infrastructure/repositories/history.repository.js';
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

export async function restoreProject(idOrKey:string,expectedVersion:number, actor:ActorContext):Promise<Project> {

  return db.transaction(async (tx)=>{

    const existing = UUID_REGEX.test(idOrKey.trim())
      ? await findProjectByIdIncludingDeleted(idOrKey.trim(), tx)
      : await findProjectByPrefixIncludingDeleted(idOrKey.trim().toUpperCase(), tx);

    if(!existing){
      throw new NotFoundError(`Proyecto no encontrado: ${idOrKey}`);
    }

    if(existing.deletedAt === null){
      throw new ValidationError(`El proyecto ${existing.keyPrefix} no está borrado lógicamente; no se puede restaurar.`);
    }

    const restoredProject= await restoreWithOptimisticLock(existing.id,expectedVersion,tx);

    if(!restoredProject){
      const currentProject= await findProjectByIdIncludingDeleted(existing.id, tx);

      if(!currentProject){
        throw new NotFoundError(`Proyecto con id: ${existing.id} no encontrado`);
      }

      throw new VersionConflictError(`La version: ${expectedVersion} no coincide con la version del proyecto: ${currentProject.version}`);
    }

    const newHistory: NewHistoryEntry={
      entityType: 'PROJECT',
      entityId: restoredProject.id,
      entityKey: restoredProject.keyPrefix,
      actorType: actor.actorType,
      clientSource: actor.clientSource,
      modelName: actor.modelName ?? null,
      action: 'RESTORED',
      summary: `Proyecto ${restoredProject.keyPrefix} (${restoredProject.name}) restaurado`,
    };
    
    await createHistoryRepo(newHistory,tx)

    return restoredProject;

  })
  
}

export type ProjectContext = {
  project: Project;
  taskCounts: Record<TaskStatus, number>;
  lastHandoffNote: string | null;
  blockedTasks: typeof tasks.$inferSelect[];
  recentHistory: HistoryEntry[];
};

export async function getProjectContext(idOrKey: string, _actor: ActorContext): Promise<ProjectContext> {

  return db.transaction(async (tx)=>{

    // 1) Resolver el proyecto (debe existir; puede estar borrado o no).
    const project = UUID_REGEX.test(idOrKey.trim())
      ? await findProjectByIdIncludingDeleted(idOrKey.trim(), tx)
      : await findProjectByPrefixIncludingDeleted(idOrKey.trim().toUpperCase(), tx);

    if(!project){
      throw new NotFoundError(`Proyecto no encontrado: ${idOrKey}`);
    }

    // 2) Conteos de tareas por estado (solo activas, no borradas).
    const rows = await tx
      .select({
        status: tasks.status,
        count: count(),
      })
      .from(tasks)
      .where(
        and(
          eq(tasks.projectId, project.id),
          isNull(tasks.deletedAt),
        ),
      )
      .groupBy(tasks.status);

    const taskCounts: Record<TaskStatus, number> = {
      BACKLOG: 0,
      TODO: 0,
      IN_PROGRESS: 0,
      BLOCKED: 0,
      IN_REVIEW: 0,
      DONE: 0,
      CANCELLED: 0,
    };

    for (const row of rows) {
      taskCounts[row.status] = Number(row.count);
    }

    // 3) Última handoffNote entre las tareas del proyecto (más reciente primero).
    const [lastHandoffRow] = await tx
      .select({ handoffNote: tasks.handoffNote })
      .from(tasks)
      .where(
        and(
          eq(tasks.projectId, project.id),
          isNull(tasks.deletedAt),
          isNotNull(tasks.handoffNote),
        ),
      )
      .orderBy(desc(tasks.updatedAt))
      .limit(1);

    const lastHandoffNote = lastHandoffRow?.handoffNote ?? null;

    // 4) Tareas bloqueadas del proyecto.
    const blockedTasks = await tx
      .select()
      .from(tasks)
      .where(
        and(
          eq(tasks.projectId, project.id),
          eq(tasks.status, 'BLOCKED'),
          isNull(tasks.deletedAt),
        ),
      )
      .orderBy(asc(tasks.createdAt))
      .limit(10);

    // 5) Historial reciente del proyecto (últimas 10 entradas).
    const recentHistory = await tx
      .select()
      .from(history)
      .where(
        and(
          eq(history.entityType, 'PROJECT'),
          eq(history.entityId, project.id),
        ),
      )
      .orderBy(desc(history.createdAt))
      .limit(10);

    return {
      project,
      taskCounts,
      lastHandoffNote,
      blockedTasks,
      recentHistory,
    };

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