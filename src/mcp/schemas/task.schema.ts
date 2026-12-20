import { z } from 'zod';
import { PRIORITIES, TASK_STATUSES } from '../../domain/enums.js';
import { exactlyOneOf, expectedVersionField, nullable } from '../schemas/shared.schema.js';

/** Mensaje único para no duplicar texto entre la tool y el servicio. */
/*
- Los schemas son `z.strictObject` (Zod 4): un campo desconocido (p. ej.
 *   `handoff_note` en vez de `handoffNote`) FALLA en vez de descartarse en
 *   silencio.
*/
export const NO_CHANGES_MESSAGE =
  'No hay cambios que aplicar. Indica al menos un campo: title, description, status, priority, assignedTo, estimatedHours, dueDate o handoffNote.';

export const IDENTIFIER_MESSAGE =
  'Indica exactamente uno: id (UUID) o shortKey (ej. MCP-12).';

export const PROJECT_FILTER_MESSAGE =
  'Indica `projectId` (UUID) o `projectKey` (ej. MCP), pero no ambos a la vez.';

/** Identificador del proyecto padre: UUID interno o prefijo legible. */
const projectIdentifierFields = {
  projectId: z.uuid().optional().describe('UUID interno del proyecto.'),
  projectKey: z
    .string()
    .trim()
    .min(1)
    .max(8)
    .optional()
    .describe('Prefijo legible del proyecto, ej. MCP (máximo 8 caracteres).'),
};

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

export const createTaskSchema = z
  .strictObject({
    ...projectIdentifierFields,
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
  })
  .refine(exactlyOneOf('projectId', 'projectKey'), {
    message: PROJECT_FILTER_MESSAGE,
    path: ['projectId'],
  });

export const updateTaskSchema = z
  .strictObject({
    ...identifierFields,
    expectedVersion:expectedVersionField("get_task"),
    title: z.string().trim().min(1).max(300).optional(),
    description: nullable(z.string()).optional(),
    status: z.enum(TASK_STATUSES).optional(),
    priority: z.enum(PRIORITIES).optional(),
    assignedTo: nullable(z.string().trim().min(1).max(100)).optional(),
    estimatedHours: nullable(z.number().nonnegative().max(9999.99)).optional(),
    dueDate: nullable(z.string().datetime()).optional(),
    handoffNote: nullable(z.string()).optional(),
  })
  .refine(exactlyOneOf('id','shortKey'), {
    message: IDENTIFIER_MESSAGE,
    path: ['id'],
  });

export const getTaskSchema = z
  .strictObject({ ...identifierFields })
  .refine(exactlyOneOf('id','shortKey'), {
    message: IDENTIFIER_MESSAGE,
    path: ['id'],
  });

export const deleteTaskSchema = z
  .strictObject({
    ...identifierFields,
    expectedVersion:expectedVersionField("get_task"),
  })
  .refine(exactlyOneOf('id','shortKey'), {
    message: IDENTIFIER_MESSAGE,
    path: ['id'],
  });

export const restoreTaskSchema = z
  .strictObject({
    ...identifierFields,
    expectedVersion:expectedVersionField("restore_task"),
  })
  .refine(exactlyOneOf('id','shortKey'), {
    message: IDENTIFIER_MESSAGE,
    path: ['id'],
  });

export const listTasksSchema = z
  .strictObject({
    ...projectIdentifierFields,
    status: z.enum(TASK_STATUSES).optional(),
    priority: z.enum(PRIORITIES).optional(),
    assignedTo: z.string().trim().min(1).max(100).optional(),
    limit: z.number().int().min(1).max(100).optional(),
  })
  .refine(
    (v) => !(v.projectId !== undefined && v.projectKey !== undefined),
    {
      message: PROJECT_FILTER_MESSAGE,
      path: ['projectId'],
    },
  );

export const searchTasksSchema = z.strictObject({
  query: z
    .string()
    .trim()
    .min(1, 'La consulta de búsqueda no puede estar vacía')
    .describe('Texto a buscar en título y descripción de las tareas (búsqueda full-text en español).'),
  ...projectIdentifierFields,
  limit: z.number().int().min(1).max(50).optional(),
}).refine(
  (v) => !(v.projectId !== undefined && v.projectKey !== undefined),
  {
    message: PROJECT_FILTER_MESSAGE,
    path: ['projectId'],
  },
);

export const getNextTasksSchema = z.strictObject({
  ...projectIdentifierFields,
  limit: z.number().int().min(1).max(50).optional(),
}).refine(
  (v) => !(v.projectId !== undefined && v.projectKey !== undefined),
  {
    message: PROJECT_FILTER_MESSAGE,
    path: ['projectId'],
  },
);
