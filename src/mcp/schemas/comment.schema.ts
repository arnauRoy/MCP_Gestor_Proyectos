import { z } from 'zod';
import {
  exactlyOneOf,
  expectedVersionField,
  pickIdentifier,
} from '../schemas/shared.schema.js';

/**
 * Schema para `add_comment`.
 *
 * - `taskId` (UUID) o `shortKey` (clave legible), exactamente uno; son excluyentes.
 * - `body`: texto no vacío.
 * - `handoffNote`: opcional, actualiza la nota de relevo de la tarea si se envía.
 */
export const addCommentSchema = z
  .strictObject({
    taskId: z
      .uuid()
      .optional()
      .describe('UUID interno de la tarea.'),
    shortKey: z
      .string()
      .trim()
      .min(1)
      .max(32)
      .optional()
      .describe('Clave legible de la tarea, ej. MCP-12.'),
    body: z
      .string()
      .trim()
      .min(1, 'El cuerpo del comentario no puede estar vacío')
      .describe('Texto del comentario.'),
    handoffNote: z
      .string()
      .trim()
      .optional()
      .describe(
        'Nota de relevo opcional para actualizar en la tarea (ej. "Pendiente: API pendiente de revisar").',
      ),
    expectedVersion: expectedVersionField("add_comment").optional(),
  })
  .refine(exactlyOneOf('taskId', 'shortKey'), {
    message:
      'Indica exactamente uno: taskId (UUID) o shortKey (ej. MCP-12).',
    path: ['taskId'],
  });

export const commentIdentifierMessage =
  'Indica exactamente uno: taskId (UUID) o shortKey (ej. MCP-12).';

export function pickCommentIdentifier(
  input: { taskId?: string | undefined; shortKey?: string | undefined },
): string {
  return pickIdentifier(
    input.taskId,
    input.shortKey,
    commentIdentifierMessage,
  );
}
