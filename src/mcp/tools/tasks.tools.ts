import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  createTask,
  getTaskWithCommentsAndHistory,
  restoreTask,
  searchTasks,
  getNextTasks,
  softDeleteTask,
  listTasks,
  updateTask,
} from '../../application/services/task.service.js';
import { ValidationError } from '../../domain/errors.js';
import type { TaskUpdateChanges } from '../../infrastructure/repositories/tasks.repository.js';
import { getActorContext } from '../context.js';
import { runTool } from '../errors.js';
import { formatTask, formatTaskList, formatSearchResults, formatNextTasks } from '../format/task.format.js';
import { formatComment } from '../format/comment.format.js';
import { pickIdentifier } from '../schemas/shared.schema.js';
import { createTaskSchema, 
  updateTaskSchema, 
  deleteTaskSchema, 
  getTaskSchema,
  restoreTaskSchema,
  searchTasksSchema,
  getNextTasksSchema,
  NO_CHANGES_MESSAGE,
  IDENTIFIER_MESSAGE,
  listTasksSchema
} from '../schemas/task.schema.js';

/**
 * Tools de tareas (Fase 1A).
 *
 * Reglas de esta capa:
 * - Solo valida con Zod y llama a `task.service`; la lógica vive en la capa de
 *   aplicación.
 * - Los límites de longitud replican el esquema PostgreSQL (plan §8.2) para
 *   que el error llegue antes que el de la base de datos.
 * - Las tools de escritura usan `expectedVersion` (bloqueo optimista, §8.3).
 */


type TaskChangesInput = {
  title?: string | undefined;
  description?: string | null | undefined;
  status?: TaskUpdateChanges['status'];
  priority?: TaskUpdateChanges['priority'];
  assignedTo?: string | null | undefined;
  estimatedHours?: number | null | undefined;
  dueDate?: string | null | undefined;
  handoffNote?: string | null | undefined;
};

/**
 * Construye `TaskUpdateChanges` SOLO con claves presentes en la entrada.
 *
 * Por qué no usar `...rest`: inyectar `estimatedHours: undefined` o
 * `dueDate: undefined` haría que Drizzle intentara escribir esas columnas
 * (o que un futuro repo las interpretara como "limpiar"). Aquí "ausente"
 * significa "no tocar".
 */
function buildTaskUpdateChanges(input: TaskChangesInput): TaskUpdateChanges {
  const changes: TaskUpdateChanges = {};

  if (input.title !== undefined) changes.title = input.title;
  if (input.description !== undefined) changes.description = input.description;
  if (input.status !== undefined) changes.status = input.status;
  if (input.priority !== undefined) changes.priority = input.priority;
  if (input.assignedTo !== undefined) changes.assignedTo = input.assignedTo;
  if (input.handoffNote !== undefined) changes.handoffNote = input.handoffNote;

  if (input.estimatedHours !== undefined) {
    // `numeric(6,2)` se maneja como string en Drizzle; `null` limpia la columna.
    changes.estimatedHours =
      input.estimatedHours === null ? null : String(input.estimatedHours);
  }

  if (input.dueDate !== undefined) {
    changes.dueDate =
      input.dueDate === null ? null : new Date(input.dueDate);
  }

  return changes;
}

export function registerTasksTools(server: McpServer): void {
  server.registerTool(
    'create_task',
    {
      description:
        'Crea una nueva tarea dentro de un proyecto existente. El `shortKey` se asigna automáticamente (ej. MCP-12).',
      inputSchema: createTaskSchema,
    },
    (input) =>
      runTool(async () => {
        const task = await createTask(
          {
            ...input,
            estimatedHours:
              input.estimatedHours !== undefined
                ? String(input.estimatedHours)
                : undefined,
            dueDate:
              input.dueDate !== undefined ? new Date(input.dueDate) : undefined,
          },
          getActorContext(),
        );

        return formatTask(task);
      }),
  );

  server.registerTool(
    'update_task',
    {
      description:
        'Actualiza los campos de una tarea existente. Identifícala con `id` (UUID) o `shortKey` (ej. MCP-12), exactamente uno. Requiere `expectedVersion` (bloqueo optimista); si hay conflicto, lee la tarea de nuevo para obtener la versión actual. Usa `null` en campos opcionales para limpiarlos.',
      inputSchema: updateTaskSchema,
    },
    (input) =>
      runTool(async () => {
        const changes = buildTaskUpdateChanges(input);

        if (Object.keys(changes).length === 0) {
          throw new ValidationError(NO_CHANGES_MESSAGE);
        }
        const identifier=pickIdentifier(input.id,input.shortKey,IDENTIFIER_MESSAGE);
        const updated = await updateTask(
          identifier,
          input.expectedVersion,
          changes,
          getActorContext(),
        );

        return formatTask(updated);
      }),
  );

  server.registerTool(
    'get_task',
    {
      description:
        'Obtiene el detalle de una tarea por su UUID (`id`) o por su clave corta (`shortKey`, ej. "MCP-12"). Indica exactamente uno de los dos.',
      inputSchema: getTaskSchema,
    },
    (input) =>
      runTool(async () => {
        const identifier = pickIdentifier(
          input.id,
          input.shortKey,
          IDENTIFIER_MESSAGE,
        );
        const { task, comments, history } = await getTaskWithCommentsAndHistory(
          identifier,
          getActorContext(),
        );

        const taskText = formatTask(task);

        const commentsText =
          comments.length > 0
            ? `\n\nComentarios:\n${comments.map(formatComment).join('\n')}`
            : '';

        const historyText =
          history.length > 0
            ? `\n\nHistorial reciente:\n${history
                .map((h) => `- ${h.createdAt} [${h.action}] ${h.summary}`)
                .join('\n')}`
            : '';

        return taskText + commentsText + historyText;
      }),
  );

  server.registerTool(
    'delete_task',
    {
      description:
        'Elimina (soft delete) una tarea existente. Identifícala con `id` (UUID) o `shortKey` (ej. MCP-12), exactamente uno. Requiere `expectedVersion` para evitar borrar sobre cambios concurrentes.',
      inputSchema: deleteTaskSchema,
    },
    (input) =>
      runTool(async () => {
        const identifier=pickIdentifier(input.id,input.shortKey,IDENTIFIER_MESSAGE);
        const deleted = await softDeleteTask(
          identifier,
          input.expectedVersion,
          getActorContext(),
        );

        return `Tarea eliminada correctamente:\n${formatTask(deleted)}`;
      }),
  );

  server.registerTool(
    'list_tasks',
    {
      description:
      'Lista las tareas existentes (excluyendo eliminadas). Todos los parámetros son opcionales: permite filtrar por proyecto (`projectId` o `projectKey`, no ambos), `status`, `priority`, `assignedTo` y limitar resultados (`limit`, por defecto 50, máximo 100). Devuelve el listado con la versión actual (`vX`) de cada tarea.',
      inputSchema: listTasksSchema,
    },
    (input) =>
      runTool(async () => {
          const tasks = await listTasks(input);
          return formatTaskList(tasks);

    }),
  );

  server.registerTool(
    'restore_task',
    {
      description:
        'Restaura una tarea eliminada lógicamente. Identifícala con `id` (UUID) o `shortKey` (ej. MCP-12), exactamente uno. Requiere `expectedVersion`, que viene de `get_task`, para evitar restaurar sobre cambios concurrentes. Solo se puede restaurar si la tarea está borrada lógicamente.',
      inputSchema: restoreTaskSchema,
    },
    (input) =>
      runTool(async () => {
        const identifier=pickIdentifier(input.id,input.shortKey,IDENTIFIER_MESSAGE);
        const restored = await restoreTask(
          identifier,
          input.expectedVersion,
          getActorContext(),
        );

        return `Tarea restaurada correctamente:\n${formatTask(restored)}`;
      }),
  );

  server.registerTool(
    'search_tasks',
    {
      description:
        'Busca tareas por texto en título y descripción (búsqueda full-text en español). `query` es obligatorio. Opcionalmente filtra por proyecto (`projectId` o `projectKey`, no ambos) y limita resultados (`limit`, por defecto 20, máximo 50). Devuelve la puntuación de relevancia de cada resultado.',
      inputSchema: searchTasksSchema,
    },
    (input) =>
      runTool(async () => {
        const results = await searchTasks(
          {
            query: input.query,
            projectId: input.projectId,
            projectKey: input.projectKey,
            limit: input.limit,
          },
          getActorContext(),
        );

        return formatSearchResults(results, input.query);
      }),
  );

  server.registerTool(
    'get_next_tasks',
    {
      description:
        'Devuelve las tareas siguientes (accionables) ordenadas por prioridad (URGENT > HIGH > MEDIUM > LOW) y fecha de creación. Solo incluye estados TODO, IN_PROGRESS e IN_REVIEW, excluyendo borradas. Opcionalmente filtra por proyecto (`projectId` o `projectKey`, no ambos) y limita resultados (`limit`, por defecto 10, máximo 50).',
      inputSchema: getNextTasksSchema,
    },
    (input) =>
      runTool(async () => {
        const tasks = await getNextTasks(
          {
            projectId: input.projectId,
            projectKey: input.projectKey,
            limit: input.limit,
          },
          getActorContext(),
        );

        return formatNextTasks(tasks);
      }),
  );
}
