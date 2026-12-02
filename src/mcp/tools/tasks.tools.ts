import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  createTask,
  getTaskById,
  getTaskByKey,
  softDeleteTask,
  listTasks,
  updateTask,
} from '../../application/services/task.service.js';
import { ValidationError } from '../../domain/errors.js';
import type { TaskUpdateChanges } from '../../infrastructure/repositories/tasks.repository.js';
import { getActorContext } from '../context.js';
import { runTool } from '../errors.js';
import { formatTask, formatTaskList } from '../format/task.format.js';
import { pickIdentifier } from '../schemas/shared.schema.js';
import { createTaskSchema, 
  updateTaskSchema, 
  deleteTaskSchema, 
  getTaskSchema,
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
        // Rama directa: sin consulta extra para resolver el identificador.
        // El schema ya garantiza exactamente uno; el `if` evita el `!` y el
        // `throw` es defensivo.
        if (input.id !== undefined) {
          return formatTask(await getTaskById(input.id));
        }

        if (input.shortKey !== undefined) {
          return formatTask(await getTaskByKey(input.shortKey));
        }

        throw new ValidationError(IDENTIFIER_MESSAGE);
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
}
