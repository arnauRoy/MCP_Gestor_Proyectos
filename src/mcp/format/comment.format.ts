import type { Comment } from '../../infrastructure/database/schema/index.js';
import { formatMoment, truncate } from './format.utils.js';

/**
 * Formateador compacto de un comentario para consumo por un LLM (plan §7.2).
 *
 * Devuelve algo como:
 *
 *   Comentario por ana (2026-12-10 14:30Z):
 *   > "Revisar el índice FTS antes de cerrar la tarea."
 *
 * Los campos `null` no aplican aquí (body y author son NOT NULL).
 */
export function formatComment(comment: Comment): string {
  return `Comentario por ${comment.author} (${formatMoment(comment.createdAt)}):\n> "${truncate(comment.body, 500)}"`;
}

/**
 * Formateador de una lista de comentarios.
 */
export function formatCommentList(comments: readonly Comment[]): string {
  if (comments.length === 0) {
    return 'No hay comentarios en esta tarea.';
  }

  const lines = comments.map(
    (c) => `- ${formatComment(c)}`,
  );

  return `Comentarios (${comments.length}):\n${lines.join('\n')}`;
}
