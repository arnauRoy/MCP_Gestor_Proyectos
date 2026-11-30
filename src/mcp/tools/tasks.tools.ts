import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp";
import {z} from 'zod';
import {
  createTask,
  getTaskById,
  getTaskByKey,
  softDeleteTask,
  updateTask,
} from '../../application/services/task.service.js';
import { runTool } from '../errors.js';
import { formatTask } from '../format/task.format.js';
import { ValidationError } from '../../domain/errors.js';
import { getActorContext } from "../context.js";
import { taskStatusEnum, priorityEnum } from "../../infrastructure/database/schema/index.js";

export async function registerTasksTools(server:McpServer){
    server.registerTool(
    'create_task',
    {
      description: 'Crea una nueva tarea dentro de un proyecto existente.',
      inputSchema: {
        projectId: z.string().uuid('projectId debe ser un UUID válido'),
        title: z.string().min(1, 'El título no puede estar vacío'),
        description: z.string().optional(),
        status: z.enum(taskStatusEnum.enumValues).optional(),
        priority: z.enum(priorityEnum.enumValues).optional(),
        assignedTo: z.string().min(1).optional(),
        estimatedHours: z.number().nonnegative().optional(),
        dueDate: z
          .string()
          .datetime({ message: 'dueDate debe ser una fecha ISO-8601 válida' })
          .optional(),
        handoffNote: z.string().optional(),
      },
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
      'Actualiza los campos de una tarea existente. Requiere `expectedVersion` (bloqueo optimista); si hay conflicto, lee la tarea de nuevo para obtener la versión actual. Usa `null` en campos opcionales para limpiarlos.',
    inputSchema: {
      id: z.string().uuid(),
      expectedVersion: z.number().int().positive(),
      title: z.string().min(1).optional(),
      description: z.string().nullable().optional(),
      status: z.enum(taskStatusEnum.enumValues).optional(),
      priority: z.enum(priorityEnum.enumValues).optional(),
      assignedTo: z.string().min(1).nullable().optional(),
      estimatedHours: z.number().nonnegative().nullable().optional(),
      dueDate: z.string().datetime().nullable().optional(),
      handoffNote: z.string().nullable().optional(),
    },
  },
  ({ id, expectedVersion, ...rawChanges }) =>
    runTool(async () => {
      const updated = await updateTask(
        id,
        expectedVersion,
        {
          ...rawChanges,
          estimatedHours:
            rawChanges.estimatedHours !== undefined
              ? rawChanges.estimatedHours === null
                ? null
                : String(rawChanges.estimatedHours)
              : undefined,
          dueDate:
            rawChanges.dueDate !== undefined
              ? rawChanges.dueDate === null
                ? null
                : new Date(rawChanges.dueDate)
              : undefined,
        },
        getActorContext(),
      );

      return formatTask(updated);
    }),
);
    server.registerTool(
        'get_task',
    {
      description:
        'Obtiene el detalle de una tarea por su UUID (`id`) o por su clave corta (`shortKey`, ej. "MCP-12"). Indica al menos uno de los dos.',
      inputSchema: {
        id: z.string().uuid().optional(),
        shortKey: z.string().min(1).optional(),
      },
    },
    ({ id, shortKey }) =>
      runTool(async () => {
        if (id !== undefined) {
          return formatTask(await getTaskById(id));
        }

        if (shortKey !== undefined) {
          return formatTask(await getTaskByKey(shortKey));
        }

        throw new ValidationError(
          'Debes proporcionar `id` o `shortKey` para buscar la tarea.',
        );
      }),
  );

  server.registerTool(
    'delete_task',
    {
      description:
        'Elimina (soft delete) una tarea existente. Requiere `expectedVersion` para evitar borrar sobre cambios concurrentes.',
      inputSchema: {
        id: z.string().uuid(),
        expectedVersion: z.number().int().positive(),
      },
    },
    ({ id, expectedVersion }) =>
      runTool(async () => {
        const deleted = await softDeleteTask(
          id,
          expectedVersion,
          getActorContext(),
        );

        return `Tarea eliminada correctamente:\n${formatTask(deleted)}`;
      }),
  );


}