import { z } from 'zod';
import { PROJECT_STATUSES } from '../../domain/enums.js';
import { exactlyOneOf, expectedVersionField, nullable } from '../schemas/shared.schema.js';

/*
* - Los schemas son `z.strictObject` (Zod 4): un campo desconocido (p. ej.
 *   `key_prefix` en vez de `keyPrefix`) FALLA en vez de descartarse en
 *   silencio.
*/
export const NO_CHANGES_MESSAGE =
  'No hay cambios que aplicar. Indica al menos un campo: name, description o status.';

export const IDENTIFIER_MESSAGE =
  'Indica exactamente uno: id (UUID) o keyPrefix (ej. MCP).';

const identifierFields = {
  id: z.uuid().optional().describe('UUID interno del proyecto.'),
  keyPrefix: z
    .string()
    .trim()
    .min(1)
    .max(8)
    .optional()
    .describe('Prefijo legible del proyecto, ej. MCP (máximo 8 caracteres).'),
};

export const createProjectSchema = z.strictObject({
  keyPrefix: z
    .string()
    .trim()
    .min(1, 'El prefijo no puede estar vacío')
    .max(8, 'El prefijo no puede superar 8 caracteres')
    .regex(/^[A-Za-z0-9]+$/, 'Solo letras y números')
    .describe('Prefijo único del proyecto, se normaliza a mayúsculas.'),
  name: z
    .string()
    .trim()
    .min(1, 'El nombre no puede estar vacío')
    .max(200, 'El nombre no puede superar 200 caracteres'),
  description: z.string().optional(),
  status: z.enum(PROJECT_STATUSES).optional(),
});

export const updateProjectSchema = z
  .strictObject({
    ...identifierFields,
    expectedVersion: expectedVersionField("get_project"),
    name: z.string().trim().min(1).max(200).optional(),
    description: nullable(z.string()).optional(),
    status: z.enum(PROJECT_STATUSES).optional(),
  })
  .refine(exactlyOneOf('id', 'keyPrefix'), {
    message: IDENTIFIER_MESSAGE,
    path: ['id'],
  });

export const getProjectSchema = z
  .strictObject({ ...identifierFields })
  .refine(exactlyOneOf('id', 'keyPrefix'), {
    message: IDENTIFIER_MESSAGE,
    path: ['id'],
  });

export const listProjectsSchema = z.strictObject({
  status: z.enum(PROJECT_STATUSES).optional(),
  limit: z.number().int().min(1).max(100).optional(),
});

export const deleteProjectSchema = z
  .strictObject({
    ...identifierFields,
    expectedVersion: expectedVersionField("get_project"),
  })
  .refine(exactlyOneOf('id', 'keyPrefix'), {
    message: IDENTIFIER_MESSAGE,
    path: ['id'],
  });

export const restoreProjectSchema = z
  .strictObject({
    ...identifierFields,
    expectedVersion: expectedVersionField("restore_project"),
  })
  .refine(exactlyOneOf('id', 'keyPrefix'), {
    message: IDENTIFIER_MESSAGE,
    path: ['id'],
  });

export const getProjectContextSchema = z.strictObject({
    id: z
      .uuid()
      .optional()
      .describe(
        'UUID interno del proyecto. Es obligatorio indicar exactamente uno de `id` o `keyPrefix`.',
      ),
    keyPrefix: z
      .string()
      .trim()
      .min(1)
      .max(8)
      .optional()
      .describe('Prefijo legible del proyecto, ej. MCP.'),
  }).refine(exactlyOneOf('id', 'keyPrefix'), {
      message: IDENTIFIER_MESSAGE,
      path: ['id'],
    });
