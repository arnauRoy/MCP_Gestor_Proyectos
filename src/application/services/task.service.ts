import { db } from '../../infrastructure/database/connection.js';
import {
  type NewHistoryEntry,
  type NewTask,
  type Task,
} from '../../infrastructure/database/schema/index.js';
import { findProjectById } from '../../infrastructure/repositories/project.repository.js';
import {
  createTaskRepo,
  findTaskById,
  findTaskByKey,
  getNextNumber,
  updateWithOptimisticLock,
  softDeleteWithOptimisticLock,
  type TaskUpdateChanges,
} from '../../infrastructure/repositories/tasks.repository.js';
import { createHistoryRepo } from '../../infrastructure/repositories/history.repository.js';
import { NotFoundError, ValidationError, VersionConflictError } from '../../domain/errors.js';
import type { ActorContext } from '../../domain/types.js';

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
  projectId: string;//obliga a que tenga un project id
  source?: string;//opcional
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
  try {
    return await db.transaction(async (tx) => {
      // 1) Validar el proyecto antes de insertar: un NotFoundError de dominio
      //    es más útil que el error opaco de la FK.
      const project = await findProjectById(input.projectId, tx);

      if (project === null) {
        throw new NotFoundError(
          `Proyecto con id: ${input.projectId} no encontrado`,
        );
      }

      // 2) Secuencial por proyecto (contando también tareas borradas, para no
      //    reutilizar números) y clave legible PREFIX-N.
      const taskNumber = await getNextNumber(project.id, tx);
      const shortKey = `${project.keyPrefix}-${taskNumber}`;//crea el short key ejem: PROJ-34

      const created = await createTaskRepo(
        {
          ...input,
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
        `No se pudo crear la tarea: la clave o el número de tarea ya existe en el proyecto ${input.projectId} (conflicto de concurrencia al asignar el número)`,
      );
    }

    // Cualquier otro error se propaga tal cual (NotFoundError, fallos de BD…).
    throw error;
  }
}


export async function updateTask(id:string,expectedVersion:number,changes:TaskUpdateChanges, actor:ActorContext):Promise<Task> {

  if (changes.title !== undefined && changes.title.trim().length === 0) {
    throw new ValidationError('El título de la tarea no puede estar vacío');
  }
  return db.transaction(async(tx)=>{
    
    const updatedTask= await updateWithOptimisticLock(id,expectedVersion,changes,tx);

    if(!updatedTask){
      const currentTask= await findTaskById(id,tx);
      
      if(!currentTask){

        throw new NotFoundError(`Tarea con id: ${id} no encontrada`);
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

export async function softDeleteTask(id:string,expectedVersion:number, actor:ActorContext):Promise<Task> {

  return db.transaction(async (tx)=>{

    const deletedTask= await softDeleteWithOptimisticLock(id,expectedVersion,tx);

    if(!deletedTask){
      const currentTask= await findTaskById(id,tx);

      if(!currentTask){
        throw new NotFoundError(`Tarea con id: ${id} no encontrada`);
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

/**
 * Detecta una violación de unicidad de PostgreSQL (SQLSTATE 23505).
 *
 * Drizzle 0.45 puede envolver el error original del driver en un
 * `DrizzleQueryError`, dejándolo accesible en `.cause`. Recorremos la cadena
 * de causas sin acoplarnos a la clase concreta del error.
 */
function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;

  for (let depth = 0; depth < 5; depth += 1) {
    if (current === null || typeof current !== 'object') {
      return false;
    }

    if ((current as { code?: unknown }).code === '23505') {//Codigo de error de uniqueValidation de posgre
      return true;//comprueba si en esta anidacion esta code
    }

    current = (current as { cause?: unknown }).cause;//si no lo encuentra salta a la siguiente anidacion del objeto
  }

  return false;
}
