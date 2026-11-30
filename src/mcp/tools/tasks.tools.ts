import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  createTask,
  getTaskById,
  getTaskByKey,
  softDeleteTask,
  updateTask,
} from '../../application/services/task.service.js';
import { PRIORITIES, TASK_STATUSES } from '../../domain/enums.js';
import { ValidationError } from '../../domain/errors.js';
import type { TaskUpdateChanges } from '../../infrastructure/repositories/tasks.repository.js';
import { getActorContext } from '../context.js';
import { runTool } from '../errors.js';
import { formatTask } from '../format/task.format.js';

/**
 * Tools de tareas (Fase 1A).
 *
 * Reglas de esta capa:
 * - Solo valida con Zod y llama a `task.service`; la lógica vive en la capa de
 *   aplicación.
 * - Los schemas son `z.strictObject` (Zod 4): un campo desconocido (p. ej.
 *   `handoff_note` en vez de `handoffNote`) FALLA en vez de descartarse en
 *   silencio.
 * - Los límites de longitud replican el esquema PostgreSQL (plan §8.2) para
 *   que el error llegue antes que el de la base de datos.
 * - Las tools de escritura usan `expectedVersion` (bloqueo optimista, §8.3).
 */

/** Mensaje único para no duplicar texto entre la tool y el servicio. */
const NO_CHANGES_MESSAGE =
  'No hay cambios que aplicar. Indica al menos un campo: title, description, status, priority, assignedTo, estimatedHours, dueDate o handoffNote.';

const IDENTIFIER_MESSAGE =
  'Indica exactamente uno: id (UUID) o shortKey (ej. MCP-12).';

/**
 * Exige exactamente uno de los dos identificadores (`id` o `shortKey`).
 * Se aplica con `.refine` sobre el objeto completo para que el SDK rechace la
 * llamada antes de ejecutar el handler.
 */
function exactlyOneIdentifier(value: {
  id?: string | undefined;
  shortKey?: string | undefined;
}): boolean {
  return (value.id !== undefined) !== (value.shortKey !== undefined);
}

const identifierFields = {
  id: z.uuid().optional().describe('UUID interno de la tarea.'),
  shortKey: z
    .string()
    .trim()
    .min(1)
    .max(32)
    .optional()
    .describe('Clave legible de la tarea, ej. MCP-12.'),
};

const createTaskSchema = z.strictObject({
  projectId: z.uuid('projectId debe ser un UUID válido'),
  title: z
    .string()
    .trim()
    .min(1, 'El título no puede estar vacío')
    .max(300, 'El título no puede superar 300 caracteres'),
  description: z.string().optional(),
  status: z.enum(TASK_STATUSES).optional(),
  priority: z.enum(PRIORITIES).optional(),
  assignedTo: z
    .string()
    .trim()
    .min(1)
    .max(100, 'assignedTo no puede superar 100 caracteres')
    .optional(),
  estimatedHours: z
    .number()
    .nonnegative()
    .max(9999.99, 'estimatedHours no puede superar 9999.99')
    .optional(),
  dueDate: z
    .string()
    .datetime({ message: 'dueDate debe ser una fecha ISO-8601 válida' })
    .optional(),
  handoffNote: z.string().optional(),
  source: z
    .string()
    .trim()
    .min(1)
    .max(50, 'source no puede superar 50 caracteres')
    .optional(),
});

const updateTaskSchema = z
  .strictObject({
    ...identifierFields,
    expectedVersion: z
      .number()
      .int()
      .positive()
      .describe('Versión leída con get_task (bloqueo optimista).'),
    title: z.string().trim().min(1).max(300).optional(),
    description: z.string().nullable().optional(),
    status: z.enum(TASK_STATUSES).optional(),
    priority: z.enum(PRIORITIES).optional(),
    assignedTo: z.string().trim().min(1).max(100).nullable().optional(),
    estimatedHours: z.number().nonnegative().max(9999.99).nullable().optional(),
    dueDate: z.string().datetime().nullable().optional(),
    handoffNote: z.string().nullable().optional(),
  })
  .refine(exactlyOneIdentifier, {
    message: IDENTIFIER_MESSAGE,
    path: ['id'],
  });

const getTaskSchema = z
  .strictObject({ ...identifierFields })
  .refine(exactlyOneIdentifier, {
    message: IDENTIFIER_MESSAGE,
    path: ['id'],
  });

const deleteTaskSchema = z
  .strictObject({
    ...identifierFields,
    expectedVersion: z
      .number()
      .int()
      .positive()
      .describe('Versión leída con get_task (bloqueo optimista).'),
  })
  .refine(exactlyOneIdentifier, {
    message: IDENTIFIER_MESSAGE,
    path: ['id'],
  });

/**
 * Resuelve `id` o `shortKey` al UUID interno.
 *
 * Por qué es asíncrono: `updateTask` y `softDeleteTask` reciben un UUID y
 * filtran por `tasks.id`. Si les pasáramos `"MCP-12"`, PostgreSQL fallaría con
 * `22P02 invalid input syntax for type uuid`. Por eso una `shortKey` se
 * traduce primero a su UUID con `getTaskByKey`.
 *
 * El schema ya exige exactamente uno de los dos; el `throw` final es defensivo
 * para cualquier consumidor que llame al helper sin pasar por Zod.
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
        const identifier=input.id??input.shortKey!;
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
        const identifier=input.id??input.shortKey!;
        const deleted = await softDeleteTask(
          identifier,
          input.expectedVersion,
          getActorContext(),
        );

        return `Tarea eliminada correctamente:\n${formatTask(deleted)}`;
      }),
  );
}
