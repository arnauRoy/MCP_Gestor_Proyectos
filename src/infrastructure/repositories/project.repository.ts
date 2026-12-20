import { and, asc, eq, isNotNull, isNull, sql } from 'drizzle-orm';//Para el filtrado de consultas
import { db,} from '../database/connection.js';
import { projects, type NewProject, type Project, type ProjectStatus } from '../database/schema/index.js';
import { type DbExecutor } from './types.js';
// Permite pasar tanto `db` como una transacción `tx`
//Transacciones nos permiten hacer rollback si no se ejecuta toda la consulta

// `keyPrefix` se excluye a propósito: los `short_key` de las tareas ya generados
// (ej. MCP-1) lo incluyen, así que cambiarlo los dejaría inconsistentes.
export type ProjectUpdateChanges = Partial<
  Omit<NewProject, 'id' | 'keyPrefix' |'createdAt' | 'version' | 'updatedAt'| 'deletedAt'>
>;//Restringe los campos que pueden ser modificados en el update


export type ListProjectsFilters = {
  status?: ProjectStatus | undefined;
  limit?: number | undefined;
};


export async function findProjectById(id:string,executor:DbExecutor=db):Promise<Project | null>{

    const [project]:Project[] = await executor//desestructuracion guardamos el primer y unico resultado
    .select()
    .from(projects)
    .where(and(
        isNull(projects.deletedAt),
        eq(projects.id,id))
    )
    .limit(1);

    return project ?? null; //si project es nulo o undefined devuelve null
}   

export async function findProjectByPrefix(KeyPrefix:string,executor:DbExecutor=db):Promise<Project |null>{

    const prefixNormalized=KeyPrefix.toUpperCase().trim();

    const [project]:Project[]=await executor
    .select()
    .from(projects)
    .where(and(
        isNull(projects.deletedAt),
        eq(projects.keyPrefix,prefixNormalized)
    ));

    return project ?? null;
}

export async function findProjects(filter:ListProjectsFilters,executor: DbExecutor = db): Promise<Project[]>{

  const conditions = [isNull(projects.deletedAt)];
  

  if(filter.status!==undefined){
    conditions.push(eq(projects.status,filter.status))
  }

    const projectsResult =await executor
    .select()
    .from(projects)
    .where(
        and(...conditions))
      .orderBy(asc(projects.createdAt))
      .limit(filter.limit??50);

    return projectsResult;
}

export async function createProjectRepo(
  newProject: NewProject,
  executor: DbExecutor = db
): Promise<Project> {
  const [project] = await executor
    .insert(projects)
    .values(newProject)
    .returning();

    if (!project) {
        throw new Error('No se pudo insertar el proyecto en la base de datos');
    }

  return project;
}

export async function updateWithOptimisticLock(
  id: string,
  expectedVersion: number,
  changes: ProjectUpdateChanges,
  executor: DbExecutor = db,
): Promise<Project | null> {
  const [updated] = await executor
    .update(projects)
    .set({
      ...changes,
      version: sql`${projects.version} + 1`,//incremento directamente en la bd
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(projects.id, id),
        eq(projects.version, expectedVersion),
        isNull(projects.deletedAt),
      ),
    )
    .returning();

  return updated ?? null;//null si la versión no coincide o el proyecto está borrado
}

export async function softDeleteWithOptimisticLock(
  id: string,
  expectedVersion: number,
  executor: DbExecutor = db,
): Promise<Project | null> {
  const now = new Date();

  const [deleted] = await executor
    .update(projects)
    .set({
      deletedAt: now,
      updatedAt: now,
      version: sql`${projects.version} + 1`,
    })
    .where(
      and(
        eq(projects.id, id),
        eq(projects.version, expectedVersion),
        isNull(projects.deletedAt),
      ),
    )
    .returning();

  return deleted ?? null;//null si la versión no coincide o ya estaba borrado
}

export async function findProjectByIdIncludingDeleted(
  id: string,
  executor: DbExecutor = db,
): Promise<Project | null> {
  const [project] = await executor
    .select()
    .from(projects)
    .where(eq(projects.id, id))
    .limit(1);

  return project ?? null;
}

export async function findProjectByPrefixIncludingDeleted(
  keyPrefix: string,
  executor: DbExecutor = db,
): Promise<Project | null> {
  const prefixNormalized = keyPrefix.toUpperCase().trim();

  const [project] = await executor
    .select()
    .from(projects)
    .where(eq(projects.keyPrefix, prefixNormalized))
    .limit(1);

  return project ?? null;
}

export async function restoreWithOptimisticLock(
  id: string,
  expectedVersion: number,
  executor: DbExecutor = db,
): Promise<Project | null> {
  const [restored] = await executor
    .update(projects)
    .set({
      deletedAt: null,
      version: sql`${projects.version} + 1`,//incremento directamente en la bd
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(projects.id, id),
        eq(projects.version, expectedVersion),
        isNotNull(projects.deletedAt),//solo restaurar si está borrado lógicamente
      ),
    )
    .returning();

  return restored ?? null;//null si la versión no coincide o no estaba borrado
}