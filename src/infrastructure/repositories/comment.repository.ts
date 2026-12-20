import { and, asc, eq, isNull } from 'drizzle-orm';//Para el filtrado de consultas
import { db } from '../database/connection.js';
import { comments, type Comment, type NewComment } from '../database/schema/index.js';
import { type DbExecutor } from './types.js';
// Permite pasar tanto `db` como una transacción `tx`
// Transacciones nos permiten hacer rollback si no se ejecuta toda la consulta

export async function createCommentRepo(
  newComment: NewComment,
  executor: DbExecutor = db,
): Promise<Comment> {
  const [comment] = await executor
    .insert(comments)
    .values(newComment)
    .returning();

  if (!comment) {
    throw new Error('No se pudo insertar el comentario en la base de datos');
  }

  return comment;
}

export async function findCommentsByTaskId(
  taskId: string,
  executor: DbExecutor = db,
): Promise<Comment[]> {
  return executor
    .select()
    .from(comments)
    .where(and(eq(comments.taskId, taskId), isNull(comments.deletedAt)))
    .orderBy(asc(comments.createdAt));
}

export async function softDeleteCommentRepo(
  id: string,
  executor: DbExecutor = db,
): Promise<Comment | null> {
  const now = new Date();

  const [deleted] = await executor
    .update(comments)
    .set({
      deletedAt: now,
      updatedAt: now,
    })
    .where(and(eq(comments.id, id), isNull(comments.deletedAt)))
    .returning();

  return deleted ?? null;//null si el comentario ya estaba borrado o no existe
}
