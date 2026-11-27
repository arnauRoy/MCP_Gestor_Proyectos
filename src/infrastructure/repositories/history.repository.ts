import { and,desc, eq} from 'drizzle-orm';//Para el filtrado de consultas
import { db} from '../database/connection.js';
import { history,type HistoryEntry, type NewHistoryEntry} from '../database/schema/index.js';
import { type DbExecutor } from './types.js';

export async function createHistoryRepo(newHistoryEntry:NewHistoryEntry, executor:DbExecutor=db):Promise<HistoryEntry> {
    const [newHistory]= await executor
    .insert(history)
    .values(newHistoryEntry)
    .returning();
    
    if(!newHistory){
        throw new Error('No se pudo insertar el historial en la base de datos');
    }

    return newHistory;

}

export async function listByEntity(entityType:string,entityId:string, executor:DbExecutor=db):Promise<HistoryEntry[]> {
    
    return executor
    .select()
    .from(history)
    .where(and(
        eq(history.entityType,entityType),
        eq(history.entityId,entityId)
    ))
    .orderBy(desc(history.createdAt));
}

export async function listRecent(limit=20,executor:DbExecutor=db):Promise<HistoryEntry[]> {
    
    return executor
    .select()
    .from(history)
    .orderBy(desc(history.createdAt))
    .limit(limit);
}