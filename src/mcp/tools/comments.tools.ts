import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { addCommentToTask } from '../../application/services/comment.service.js';
import { getActorContext } from '../context.js';
import { runTool } from '../errors.js';
import { formatComment } from '../format/comment.format.js';
import {
  addCommentSchema,
  pickCommentIdentifier,
} from '../schemas/comment.schema.js';

/**
 * Tools de comentarios (Fase 2).
 *
 * Reglas de esta capa:
 * - Solo valida con Zod y llama a `comment.service`; la lógica vive en la
 *   capa de aplicación.
 * - `taskId` (UUID) y `shortKey` son excluyentes (exactlyOneOf en el schema).
 * - `handoffNote` es opcional: si se envía, actualiza la nota de relevo de la
 *   tarea dentro de la misma transacción.
 */

export function registerCommentsTools(server: McpServer): void {
  server.registerTool(
    'add_comment',
    {
      description:
        'Añade un comentario a una tarea existente. Identifícala con `taskId` (UUID) o `shortKey` (ej. MCP-12), exactamente uno. `body` es el texto del comentario (no vacío). Opcionalmente, `handoffNote` actualiza la nota de relevo de la tarea. Devuelve el comentario creado.',
      inputSchema: addCommentSchema,
    },
    (input) =>
      runTool(async () => {
        const taskIdOrKey = pickCommentIdentifier({
          taskId: input.taskId,
          shortKey: input.shortKey,
        });

        const comment = await addCommentToTask(
          {
            taskIdOrKey,
            body: input.body,
            handoffNote: input.handoffNote,
            expectedVersion: input.expectedVersion,
          },
          getActorContext(),
        );

        return formatComment(comment);
      }),
  );
}
