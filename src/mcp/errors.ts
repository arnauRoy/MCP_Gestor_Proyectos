import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { DomainError } from '../domain/errors.js';
import { logger } from '../infrastructure/logging/logger.js';

/**
 * Traduce cualquier error a una respuesta MCP de error.
 *
 * Reglas:
 * - Los errores de dominio (`NotFoundError`, `VersionConflictError`,
 *   `ValidationError`) son esperables y útiles para el LLM: se devuelven como
 *   `[CODIGO] mensaje`, sin stack ni detalles internos.
 * - Cualquier otro error es un fallo del servidor. Al cliente solo le llega un
 *   texto genérico `[INTERNAL_ERROR]`; el mensaje real y el stack se escriben
 *   en stderr con el logger (NUNCA por stdout, que es del JSON-RPC).
 */
export function toToolError(error: unknown): CallToolResult {
  if (error instanceof DomainError) {
    return {
      isError: true,
      content: [{ type: 'text', text: `[${error.code}] ${error.message}` }],
    };
  }

  const message = error instanceof Error ? error.message : String(error);
  const stack = error instanceof Error ? error.stack : undefined;

  logger.error('Error no controlado en una tool MCP', {
    error: message,
    // Con exactOptionalPropertyTypes no asignamos `undefined` a una propiedad
    // opcional: solo añadimos el stack cuando existe.
    ...(stack !== undefined ? { stack } : {}),
  });

  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: '[INTERNAL_ERROR] Error interno del servidor. Revisa los logs de stderr para más detalle.',
      },
    ],
  };
}

/**
 * Envuelve el handler de una tool MCP para estandarizar salida y errores.
 */
export async function runTool(
  fn: () => Promise<string>,
): Promise<CallToolResult> {
  try {
    const text = await fn();

    return {
      content: [{ type: 'text', text }],
    };
  } catch (error) {
    return toToolError(error);
  }
}