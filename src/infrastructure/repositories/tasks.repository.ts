import { db } from '../database/connection.js';
import { and,max,sql, eq, isNull,asc } from 'drizzle-orm';//Para el filtrado de consultas
import { tasks, type NewTask, type Task, type TaskStatus, type Priority } from '../database/schema/index.js';
import { type DbExecutor } from './types.js';

export type EditableTaskFields = Partial<
  Omit<NewTask, 'id' | 'projectId' | 'taskNumber' | 'shortKey' | 'createdAt' | 'version' | 'updatedAt'| 'deletedAt'>
>;//Restringe los campos que pueden ser modificados en el update
export type TaskUpdateChanges = {
  [K in keyof EditableTaskFields]?: EditableTaskFields[K] | undefined;
}

export type ListTasksFilters = {
  projectId?: string | undefined;
  status?: TaskStatus | undefined;
  priority?: Priority | undefined;
  assignedTo?: string | undefined;
  limit?: number | undefined;
};

export async function findTasks(
  filter: ListTasksFilters = {},
  executor: DbExecutor = db,
): Promise<Task[]> {
  
  const conditions = [isNull(tasks.deletedAt)];

  if (filter.projectId !== undefined) {
    conditions.push(eq(tasks.projectId, filter.projectId));
  }

  if (filter.status !== undefined) {
    conditions.push(eq(tasks.status, filter.status));
  }

  if (filter.priority !== undefined) {
    conditions.push(eq(tasks.priority, filter.priority));
  }

  if (filter.assignedTo !== undefined) {
    conditions.push(eq(tasks.assignedTo, filter.assignedTo));
  }

  return executor
    .select()
    .from(tasks)
    .where(and(...conditions))
    .orderBy(asc(tasks.createdAt))
    .limit(filter.limit ?? 50);
}

export async function findTaskById(id:string,executor:DbExecutor=db):Promise<Task |null> {

    const [task] = await executor
    .select()
    .from(tasks)
    .where(and(
        isNull(tasks.deletedAt),
        eq(tasks.id,id)
    ))
    .limit(1);

    return task ?? null;
}

export async function findTaskByKey(key:string,executor:DbExecutor=db):Promise<Task | null> {

    const [task] = await executor
    .select()
    .from(tasks)
    .where(and(
         isNull(tasks.deletedAt),
        eq(tasks.shortKey,key)
    )).limit(1);

    return task ?? null;   
}

export async function getNextNumber( //saber el siguiente numero de la tarea
  projectId: string,
  executor: DbExecutor = db,
): Promise<number> {
  const [result] = await executor
    .select({ maxNumber: max(tasks.taskNumber) })//Busca la tarea con mayor numero
    .from(tasks)
    .where(eq(tasks.projectId, projectId));

  const currentMax = result?.maxNumber ?? 0;
  return currentMax + 1;
}

export async function createTaskRepo(newTask:NewTask, executor:DbExecutor=db):Promise<Task> {
  
    const [task]= await executor
    .insert(tasks)
    .values(newTask)
    .returning();

    if(!task){
      throw new Error("No se pudo insertar la tarea en el projecto");
    }

    return task;

}

export async function updateWithOptimisticLock(
  id: string,
  expectedVersion: number,
  changes: TaskUpdateChanges,
  executor: DbExecutor = db,
): Promise<Task | null> {
  const [updated] = await executor
    .update(tasks)
    .set({
      ...changes,
      version: sql`${tasks.version} + 1`,//incremento directamente en la bd
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(tasks.id, id),
        eq(tasks.version, expectedVersion),
        isNull(tasks.deletedAt),
      ),
    )
    .returning();

  return updated ?? null;
}

export async function softDeleteWithOptimisticLock(
  id: string,
  expectedVersion: number,
  executor: DbExecutor = db,
): Promise<Task | null> {
  const now = new Date();

  const [deleted] = await executor
    .update(tasks)
    .set({
      deletedAt: now,
      updatedAt: now,
      version: sql`${tasks.version} + 1`,
    })
    .where(
      and(
        eq(tasks.id, id),
        eq(tasks.version, expectedVersion),
        isNull(tasks.deletedAt),
      ),
    )
    .returning();

  return deleted ?? null;
}
