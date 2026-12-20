import { db } from '../../infrastructure/database/connection.js';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import {
  type Comment,
  type HistoryEntry,
  type NewHistoryEntry,
  type NewTask,
  type Task,
} from '../../infrastructure/database/schema/index.js';
import { tasks } from '../../infrastructure/database/schema/index.js';
import { findProjectById } from '../../infrastructure/repositories/project.repository.js';
import { findCommentsByTaskId } from '../../infrastructure/repositories/comment.repository.js';
import { listByEntity } from '../../infrastructure/repositories/history.repository.js';
import {
  createTaskRepo,
  findTaskById,
  findTaskByIdIncludingDeleted,
  findTaskByKey,
  findTaskByKeyIncludingDeleted,
  getNextNumber,
  restoreWithOptimisticLock,
  searchTasksRepository,
  softDeleteWithOptimisticLock,
  updateWithOptimisticLock,
  findTasks,
  type TaskUpdateChanges,
  type ListTasksFilters,
  type TaskWithScore,
} from '../../infrastructure/repositories/tasks.repository.js';
import { createHistoryRepo } from '../../infrastructure/repositories/history.repository.js';
import { NotFoundError, ValidationError, VersionConflictError } from '../../domain/errors.js';
import type { ActorContext } from '../../domain/types.js';
import { isUniqueViolation } from '../../infrastructure/database/errors.js';
import type { DbExecutor } from '../../infrastructure/repositories/types.js';
import { getProjectByPrefix } from './project.service.js';
/**
 * Entrada pública para crear una tarea.
 *
 * Partimos de `NewTask` (lo que Drizzle acepta en un INSERT) y quitamos todo lo
 * que NO decide el cliente:
 * - `id`: lo genera PostgreSQL (gen_random_uuid()).
 * - `projectId`: se añade aparte como obligatorio (uuid validado en la tool).
 * - `shortKey` y `taskNumber`: los calcula el servicio dentro de la transacción.
 * - `version` y marcas de tiempo: las gestiona la base de datos.
 * - `searchVector`: es una columna GENERATED, nunca se inserta.
 *
 * `source` se vuelve opcional: si el cliente no lo envía, usamos el origen de
 * la llamada (`actor.clientSource`, p. ej. MCP_CLIENT_NAME).
 */
export type CreateTaskInput = Omit<
  NewTask,
  | 'id'
  | 'projectId'
  | 'shortKey'
  | 'taskNumber'
  | 'source'
  | 'version'
  | 'searchVector'
  | 'createdAt'
  | 'updatedAt'
  | 'deletedAt'
> & {
  projectId?: string | undefined; // UUID interno (opcional si se usa projectKey)
  projectKey?: string | undefined; // Prefijo legible (opcional si se usa projectId)
  source?: string | undefined; // opcional
};

/**
 * Busca una tarea activa por su UUID interno.
 * Si no existe (o está borrada lógicamente) lanzamos un error de dominio.
 */
export async function getTaskById(id: string): Promise<Task> {
  const task = await findTaskById(id);

  if (task === null) {
    throw new NotFoundError(`Tarea con id: ${id} no encontrada`);
  }

  return task;
}

/**
 * Busca una tarea activa por su clave legible (`MCP-12`).
 * Normalizamos la entrada para que `mcp-12`, ` MCP-12 ` y `MCP-12` sean iguales.
 */
export async function getTaskByKey(key: string): Promise<Task> {
  const normalizedKey = key.trim().toUpperCase();

  const task = await findTaskByKey(normalizedKey);

  if (task === null) {
    throw new NotFoundError(`Tarea con clave: ${normalizedKey} no encontrada`);
  }

  return task;
}

/**
 * Obtiene una tarea con sus comentarios y su historial reciente.
 *
 * Centraliza el acceso a repositorios de lectura (tarea, comentarios,
 * historial) para que la capa MCP no importe repositorios directamente.
 * El parámetro `actor` se mantiene por coherencia con el resto de servicios,
 * aunque esta operación de lectura no lo usa.
 */
export async function getTaskWithCommentsAndHistory(
  idOrKey: string,
  _actor: ActorContext,
): Promise<{ task: Task; comments: Comment[]; history: HistoryEntry[] }> {
  const task = await resolveTask(idOrKey);

  const comments = await findCommentsByTaskId(task.id);

  const history = await listByEntity('TASK', task.id);

  return {
    task,
    comments,
    history: history.slice(0, 10),
  };
}

/**
 * Crea una tarea y su entrada de auditoría de forma atómica.
 *
 * Por qué una transacción:
 * 1. Leemos el siguiente `task_number` del proyecto y construimos `short_key`.
 * 2. Insertamos la tarea.
 * 3. Insertamos el registro en `history`.
 * Si cualquiera de los tres pasos falla, PostgreSQL revierte TODO: no quedan
 * tareas "huérfanas" sin auditoría ni huecos consumidos.
 *
 * Concurrencia: dos llamadas simultáneas pueden leer el mismo `task_number`.
 * No reintentamos en bucle; el índice único `(project_id, task_number)` (y el
 * UNIQUE de `short_key`) es la garantía final. Traducimos la violación 23505 a
 * un `ValidationError` claro para el cliente MCP.
 */
export async function createTask(
  input: CreateTaskInput,
  actor: ActorContext,
): Promise<Task> {

  const title = input.title.trim();
  if (title.length === 0) {
    throw new ValidationError('El título de la tarea no puede estar vacío');
  }

  // El cliente puede identificar el proyecto por UUID (`projectId`) o por su
  // prefijo legible (`projectKey`), pero no ambos. Resolvemos aquí el UUID para
  // que la transacción trabaje siempre con un identificador inequívoco.
  const { projectKey, ...rest } = input;

  if (rest.projectId !== undefined && projectKey !== undefined) {
    throw new ValidationError(
      'Indica `projectId` o `projectKey`, pero no ambos a la vez.',
    );
  }

  let projectId = rest.projectId;

  if (projectId === undefined) {
    if (projectKey === undefined) {
      throw new ValidationError(
        'Indica `projectId` (UUID) o `projectKey` (ej. MCP).',
      );
    }

    projectId = (await getProjectByPrefix(projectKey)).id;
  }

  try {
    return await db.transaction(async (tx) => {
      // 1) Validar el proyecto antes de insertar: un NotFoundError de dominio
      //    es más útil que el error opaco de la FK.
      const project = await findProjectById(projectId, tx);

      if (project === null) {
        throw new NotFoundError(
          `Proyecto con id: ${projectId} no encontrado`,
        );
      }

      // 2) Secuencial por proyecto (contando también tareas borradas, para no
      //    reutilizar números) y clave legible PREFIX-N.
      const taskNumber = await getNextNumber(project.id, tx);
      const shortKey = `${project.keyPrefix}-${taskNumber}`;//crea el short key ejem: PROJ-34

      const created = await createTaskRepo(
        {
          ...rest,
          // Persistimos el título ya normalizado (trim), no el original.
          title,
          projectId: project.id,
          taskNumber,
          shortKey,
          // Fallback al origen de creación (MCP_CLIENT_NAME) si no se indicó.
          source: input.source ?? actor.clientSource,
        },
        tx,
      );

      // 3) Auditoría en la MISMA transacción: si falla, no hay tarea.
      const newHistory: NewHistoryEntry = {
        entityType: 'TASK',
        entityId: created.id,
        entityKey: created.shortKey,
        actorType: actor.actorType,
        clientSource: actor.clientSource,
        modelName: actor.modelName ?? null,
        action: 'CREATED',
        summary: `Tarea ${created.shortKey} (${created.title}) creada en el proyecto ${project.keyPrefix}`,
      };

      await createHistoryRepo(newHistory, tx);

      return created;
    });
  } catch (error) {
    if (isUniqueViolation(error)) {//comrpueba si el error es por duplicados de Unique
      throw new ValidationError(
        `No se pudo crear la tarea: la clave o el número de tarea ya existe en el proyecto ${projectId} (conflicto de concurrencia al asignar el número)`,
      );
    }

    // Cualquier otro error se propaga tal cual (NotFoundError, fallos de BD…).
    throw error;
  }
}

const MAX_LIST_LIMIT = 100;
const DEFAULT_LIST_LIMIT = 50;

export type ListTasksInput = ListTasksFilters & {
  projectKey?: string | undefined;
};

export async function listTasks(input:ListTasksInput={}):Promise<Task[]>{
  
  const { projectKey, ...rest } = input;

  if (rest.projectId !== undefined && projectKey !== undefined) {
    throw new ValidationError(
      'Indica `projectId` o `projectKey`, pero no ambos a la vez.',
    );
  }

  let resolvedProjectId = rest.projectId;

  if (projectKey !== undefined && resolvedProjectId === undefined) {
    const project = await getProjectByPrefix(projectKey);
    resolvedProjectId = project.id;
  }

    const limit = Math.min(
    Math.max(input.limit ?? DEFAULT_LIST_LIMIT, 1),
    MAX_LIST_LIMIT,
  );  

  return findTasks({
    ...rest,
    projectId:resolvedProjectId,
    limit})

}

export type SearchTasksInput = {
  query: string;
  projectId?: string | undefined;
  projectKey?: string | undefined;
  limit?: number | undefined;
};

const MAX_SEARCH_LIMIT = 50;
const DEFAULT_SEARCH_LIMIT = 20;

export async function searchTasks(input: SearchTasksInput, _actor: ActorContext): Promise<TaskWithScore[]> {

  const { projectKey, ...rest } = input;

  if (rest.projectId !== undefined && projectKey !== undefined) {
    throw new ValidationError(
      'Indica `projectId` o `projectKey`, pero no ambos a la vez.',
    );
  }

  let resolvedProjectId = rest.projectId;

  if (projectKey !== undefined && resolvedProjectId === undefined) {
    const project = await getProjectByPrefix(projectKey);
    resolvedProjectId = project.id;
  }

  const limit = Math.min(
    Math.max(input.limit ?? DEFAULT_SEARCH_LIMIT, 1),
    MAX_SEARCH_LIMIT,
  );

  return searchTasksRepository(input.query, resolvedProjectId, limit);
}

export type GetNextTasksInput = {
  projectId?: string | undefined;
  projectKey?: string | undefined;
  limit?: number | undefined;
};

const MAX_NEXT_LIMIT = 50;
const DEFAULT_NEXT_LIMIT = 10;

export async function getNextTasks(input: GetNextTasksInput, _actor: ActorContext): Promise<Task[]> {

  const { projectKey, ...rest } = input;

  if (rest.projectId !== undefined && projectKey !== undefined) {
    throw new ValidationError(
      'Indica `projectId` o `projectKey`, pero no ambos a la vez.',
    );
  }

  let resolvedProjectId = rest.projectId;

  if (projectKey !== undefined && resolvedProjectId === undefined) {
    const project = await getProjectByPrefix(projectKey);
    resolvedProjectId = project.id;
  }

  const limit = Math.min(
    Math.max(input.limit ?? DEFAULT_NEXT_LIMIT, 1),
    MAX_NEXT_LIMIT,
  );

  // Orden de prioridad: URGENT > HIGH > MEDIUM > LOW.
  const priorityOrder = sql`CASE ${tasks.priority}
    WHEN 'URGENT' THEN 1
    WHEN 'HIGH' THEN 2
    WHEN 'MEDIUM' THEN 3
    WHEN 'LOW' THEN 4
    ELSE 5 END`;

  const conditions = [
    isNull(tasks.deletedAt),
    sql`${tasks.status} IN ('TODO', 'IN_PROGRESS', 'IN_REVIEW')`,
  ];

  if (resolvedProjectId !== undefined) {
    conditions.push(eq(tasks.projectId, resolvedProjectId));
  }

  return db
    .select()
    .from(tasks)
    .where(and(...conditions))
    .orderBy(priorityOrder, asc(tasks.createdAt))
    .limit(limit);
}


export async function updateTask(idOrKey:string,expectedVersion:number,changes:TaskUpdateChanges, actor:ActorContext):Promise<Task> {

  // Defensivo para cualquier consumidor (no solo la tool MCP): una actualización
  // sin campos definidos lanzaría un UPDATE que solo incrementa la versión.
  const definedChanges = Object.values(changes).filter(
    (value) => value !== undefined,
  ).length;

  if (definedChanges === 0) {
    throw new ValidationError(
      'No hay cambios que aplicar. Indica al menos un campo: title, description, status, priority, assignedTo, estimatedHours, dueDate o handoffNote.',
    );
  }

  // Normalizamos el título en una copia local antes de llegar al repositorio.
  const normalizedChanges: TaskUpdateChanges = { ...changes };

  if (normalizedChanges.title !== undefined) {
    const title = normalizedChanges.title.trim();

    if (title.length === 0) {
      throw new ValidationError('El título de la tarea no puede estar vacío');
    }

    normalizedChanges.title = title;
  }

  return db.transaction(async(tx)=>{
    const existing = await resolveTask(idOrKey, tx);
    const updatedTask= await updateWithOptimisticLock(
      existing.id,expectedVersion,normalizedChanges,tx
    );

    if(!updatedTask){
      const currentTask= await findTaskById(existing.id,tx);
      
      if(!currentTask){

        throw new NotFoundError(`Tarea con id: ${existing.id} no encontrada`);
      }

      throw new VersionConflictError(`La version: ${expectedVersion} no coincide con la version de la tarea: ${currentTask.version}`);

    }


    const newHistory: NewHistoryEntry={
      entityType: 'TASK',
      entityId: updatedTask.id,
      entityKey: updatedTask.shortKey,
      actorType: actor.actorType,
      clientSource: actor.clientSource,
      modelName: actor.modelName ?? null,
      action: 'UPDATED',
      summary: `Tarea ${updatedTask.shortKey} (${updatedTask.title}) actualizada`,
    };
    
    await createHistoryRepo(newHistory,tx)


    return updatedTask;
  })
    
}

export async function softDeleteTask(idOrKey:string,expectedVersion:number, actor:ActorContext):Promise<Task> {

  return db.transaction(async (tx)=>{
    const existing = await resolveTask(idOrKey, tx);

    const deletedTask= await softDeleteWithOptimisticLock(existing.id,expectedVersion,tx);

    if(!deletedTask){
      const currentTask= await findTaskById(existing.id,tx);

      if(!currentTask){
        throw new NotFoundError(`Tarea con id: ${existing.id} no encontrada`);
      }
      
      throw new VersionConflictError(`La version: ${expectedVersion} no coincide con la version de la tarea: ${currentTask.version}`);

    }

    const newHistory: NewHistoryEntry={
      entityType: 'TASK',
      entityId: deletedTask.id,
      entityKey: deletedTask.shortKey,
      actorType: actor.actorType,
      clientSource: actor.clientSource,
      modelName: actor.modelName ?? null,
      action: 'DELETED',
      summary: `Tarea ${deletedTask.shortKey} (${deletedTask.title}) borrada`,
    };
    
    await createHistoryRepo(newHistory,tx)

    return deletedTask;

  })
  
}

export async function restoreTask(idOrKey:string,expectedVersion:number, actor:ActorContext):Promise<Task> {

  return db.transaction(async (tx)=>{

    const existing = UUID_REGEX.test(idOrKey.trim())
      ? await findTaskByIdIncludingDeleted(idOrKey.trim(), tx)
      : await findTaskByKeyIncludingDeleted(idOrKey.trim().toUpperCase(), tx);

    if(!existing){
      throw new NotFoundError(`Tarea no encontrada: ${idOrKey}`);
    }

    if(existing.deletedAt === null){
      throw new ValidationError(`La tarea ${existing.shortKey} no está borrada lógicamente; no se puede restaurar.`);
    }

    const restoredTask= await restoreWithOptimisticLock(existing.id,expectedVersion,tx);

    if(!restoredTask){
      const currentTask= await findTaskByIdIncludingDeleted(existing.id, tx);

      if(!currentTask){
        throw new NotFoundError(`Tarea con id: ${existing.id} no encontrada`);
      }

      throw new VersionConflictError(`La version: ${expectedVersion} no coincide con la version de la tarea: ${currentTask.version}`);
    }

    const newHistory: NewHistoryEntry={
      entityType: 'TASK',
      entityId: restoredTask.id,
      entityKey: restoredTask.shortKey,
      actorType: actor.actorType,
      clientSource: actor.clientSource,
      modelName: actor.modelName ?? null,
      action: 'RESTORED',
      summary: `Tarea ${restoredTask.shortKey} (${restoredTask.title}) restaurada`,
    };
    
    await createHistoryRepo(newHistory,tx)

    return restoredTask;

  })
  
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function resolveTask(idOrKey: string, tx: DbExecutor = db): Promise<Task> {
  const normalized = idOrKey.trim();
  const task = UUID_REGEX.test(normalized)
    ? await findTaskById(normalized, tx)
    : await findTaskByKey(normalized.toUpperCase(), tx);

  if (task === null) {
    throw new NotFoundError(`Tarea no encontrada: ${idOrKey}`);
  }

  return task;
}
