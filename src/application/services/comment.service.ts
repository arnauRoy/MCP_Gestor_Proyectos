import { db } from '../../infrastructure/database/connection.js';
import {
  type Comment,
  type NewHistoryEntry,
} from '../../infrastructure/database/schema/index.js';
import { createCommentRepo } from '../../infrastructure/repositories/comment.repository.js';
import { findTaskById, findTaskByKey } from '../../infrastructure/repositories/tasks.repository.js';
import { updateWithOptimisticLock, type TaskUpdateChanges } from '../../infrastructure/repositories/tasks.repository.js';
import { createHistoryRepo } from '../../infrastructure/repositories/history.repository.js';
import { NotFoundError, ValidationError, VersionConflictError } from '../../domain/errors.js';
import type { ActorContext } from '../../domain/types.js';
import type { DbExecutor } from '../../infrastructure/repositories/types.js';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type CreateCommentInput = {
  taskId: string; // UUID interno de la tarea
  author: string;
  body: string;
};

export type AddCommentToTaskInput = {
  taskIdOrKey: string; // UUID o shortKey (ej. MCP-12)
  body: string;
  handoffNote?: string | undefined; // opcional: actualiza la nota de relevo de la tarea
  expectedVersion?: number | undefined; // bloqueo optimista al actualizar handoffNote
};

/**
 * Crea un comentario y su entrada de auditoría de forma atómica.
 *
 * Por qué una transacción:
 * 1. Insertamos el comentario.
 * 2. Insertamos el registro en `history` (acción COMMENTED).
 * Si cualquiera falla, PostgreSQL revierte TODO: no quedan comentarios sin
 * auditoría.
 *
 * `executor` permite reutilizar esta función dentro de una transacción ya
 * abierta (evita transacciones anidadas). Por defecto usa `db`.
 */
export async function createComment(
  input: CreateCommentInput,
  actor: ActorContext,
  executor: DbExecutor = db,
): Promise<Comment> {
  const body = input.body.trim();
  if (body.length === 0) {
    throw new ValidationError('El cuerpo del comentario no puede estar vacío');
  }

  const author = input.author.trim();
  if (author.length === 0) {
    throw new ValidationError('El autor del comentario no puede estar vacío');
  }

  const created = await createCommentRepo(
    {
      taskId: input.taskId,
      author,
      body,
    },
    executor,
  );

  const newHistory: NewHistoryEntry = {
    entityType: 'TASK',
    entityId: created.taskId,
    entityKey: undefined,
    actorType: actor.actorType,
    clientSource: actor.clientSource,
    modelName: actor.modelName ?? null,
    action: 'COMMENTED',
    summary: `Comentario añadido a la tarea ${created.taskId}`,
  };

  await createHistoryRepo(newHistory, executor);

  return created;
}

/**
 * Añade un comentario a una tarea existente.
 *
 * - Valida que la tarea exista y no esté borrada lógicamente.
 * - Transacción: insertar comentario + history (COMMENTED) + opcional
 *   actualización de `handoffNote` de la tarea.
 */
export async function addCommentToTask(
  input: AddCommentToTaskInput,
  actor: ActorContext,
): Promise<Comment> {
  const body = input.body.trim();
  if (body.length === 0) {
    throw new ValidationError('El cuerpo del comentario no puede estar vacío');
  }

  const normalized = input.taskIdOrKey.trim();

  return db.transaction(async (tx) => {
    // 1) Resolver la tarea por UUID o shortKey (debe existir y no estar borrada).
    const existing = UUID_REGEX.test(normalized)
      ? await findTaskById(normalized, tx)
      : await findTaskByKey(normalized.toUpperCase(), tx);

    if (existing === null) {
      throw new NotFoundError(`Tarea no encontrada: ${input.taskIdOrKey}`);
    }

    // 2) Opcional: actualizar la nota de relevo (handoffNote) de la tarea.
    if (input.handoffNote !== undefined) {
      const changes: TaskUpdateChanges = {
        handoffNote:
          input.handoffNote.trim().length === 0 ? null : input.handoffNote.trim(),
      };
      const updated = await updateWithOptimisticLock(
        existing.id,
        input.expectedVersion ?? existing.version,
        changes,
        tx,
      );
      if (updated === null) {
        throw new VersionConflictError(
          `La versión de la tarea ${existing.shortKey} ha cambiado; vuelve a leerla.`,
        );
      }
    }

    // 3) Crear el comentario + auditoría en la misma transacción (reusando `tx`).
    return createComment(
      {
        taskId: existing.id,
        author: actor.clientSource,
        body,
      },
      actor,
      tx,
    );
  });
}


