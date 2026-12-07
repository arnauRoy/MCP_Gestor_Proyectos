import { z } from 'zod';
import { ValidationError } from '../../domain/errors.js';

/**
 * Envuelve un schema Zod como anulable usando `z.union` en lugar de `.nullable()`.
 * Genera `anyOf: [T, null]` en JSON Schema, evitando el warning de portabilidad
 * de `type: ["string", "null"]` en clientes MCP basados en OpenAPI/Gemini.
 */
export function nullable<T extends z.ZodType>(schema: T) {
  return z.union([schema, z.null()]);//o acepta el schema con su validacion o es null otro valor no
}

/** Campo estándar de bloqueo optimista para tools de escritura. */
export function expectedVersionField(readToolName: string) {
  return z
    .number()
    .int()
    .positive()
    .describe(`Versión leída con ${readToolName} (bloqueo optimista).`);
}

/**
 * Predicado para `.refine(...)` que exige exactamente una de dos claves
 * (ej. `id` o `keyPrefix`, `id` o `shortKey`).
 */
export function exactlyOneOf<A extends string, B extends string>(
  keyA: A,//Recibe dos valores y donde solo uno puede ser diferente de undefined
  keyB: B,
) {
  return (value: Partial<Record<A | B, unknown>>): boolean =>
    (value[keyA] !== undefined) !== (value[keyB] !== undefined);
}

/**
 * Extrae el identificador presente tras validar con `exactlyOneOf`.
 * Elimina el uso de `!` (non-null assertion) en los handlers.
 */
export function pickIdentifier(
  primary: string | undefined,
  secondary: string | undefined,
  error:string,
): string {
  const value = primary ?? secondary;
  if (value === undefined) {
    throw new ValidationError(error);
  }
  return value;
}


