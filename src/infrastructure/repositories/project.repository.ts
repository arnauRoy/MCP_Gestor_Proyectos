import { and,asc, eq, isNull } from 'drizzle-orm';//Para el filtrado de consultas
import { db, type Database } from '../database/connection.js';
import { projects, type NewProject, type Project } from '../database/schema/index.js';

// Permite pasar tanto `db` como una transacción `tx`
//Transacciones nos permiten hacer rollback si no se ejecuta toda la consulta
export type DbExecutor = Pick<Database, 'select' | 'insert' | 'update'>;//limita las operaciones que puede usar

export async function findById(id:string,executor:DbExecutor=db):Promise<Project | null>{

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

export async function findByPrefix(KeyPrefix:string,executor:DbExecutor=db):Promise<Project |null>{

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

export async function listActive(executor: DbExecutor = db): Promise<Project[]>{

    const projectsResult:Project[] =await executor
    .select()
    .from(projects)
    .where(
        and(
            isNull(projects.deletedAt),
            (eq(projects.status,'ACTIVE'))
        )
    ).orderBy(asc(projects.createdAt));

    return projectsResult;
}

export async function createProjectRepo(
  newProject: NewProject,
  executor: DbExecutor = db
): Promise<Project> {
  const [project]: Project[] = await executor
    .insert(projects)
    .values(newProject)
    .returning();

    if (!project) {
        throw new Error('No se pudo insertar el proyecto en la base de datos');
    }

  return project;
}