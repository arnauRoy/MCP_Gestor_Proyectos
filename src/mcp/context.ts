/**
 * Construye el contexto de auditoría de una llamada MCP a partir del entorno.
 *
 * El protocolo MCP no informa de forma fiable de qué cliente o modelo está
 * llamando, así que cada cliente local inyecta variables fijas en su
 * configuración (Claude Desktop, Cursor, VS Code…):
 *
 *   MCP_CLIENT_NAME=claude-desktop   → obligatoria en la práctica
 *   MCP_MODEL_NAME=claude-sonnet-4   → opcional
 *
 * `actorType` es siempre `AI_AGENT`: quien invoca una tool es una IA a través
 * del servidor. `modelName` se normaliza a `null` cuando no viene, que es lo
 * que espera la columna `history.model_name`.
 *
 * Los valores se recortan a la longitud de las columnas de auditoría
 * (`history.client_source` varchar(50), `history.model_name` varchar(100)):
 * PostgreSQL rechazaría el INSERT si se exceden. El aviso se emite una sola vez
 * por proceso para no inundar stderr en cada tool.
 *
 * Este archivo es infraestructura de contexto: no valida con Zod porque no
 * recibe datos del cliente MCP, solo lee `process.env`.
 */
import type { ActorContext } from '../domain/types.js';
import { logger } from '../infrastructure/logging/logger.js';

const CLIENT_SOURCE_MAX = 50;
const MODEL_NAME_MAX = 100;

let hasWarnedTruncation = false;

export function getActorContext(): ActorContext {
  // `.trim()` evita valores accidentales con espacios al copiar la config.
  const rawClientSource = process.env.MCP_CLIENT_NAME?.trim() || 'unknown-client';
  const rawModelName = process.env.MCP_MODEL_NAME?.trim() || null;

  const clientSource = rawClientSource.slice(0, CLIENT_SOURCE_MAX);
  const modelName =
    rawModelName === null ? null : rawModelName.slice(0, MODEL_NAME_MAX);

  if (
    !hasWarnedTruncation &&
    (clientSource !== rawClientSource || modelName !== rawModelName)
  ) {
    hasWarnedTruncation = true;
    logger.warn('Variables de auditoría recortadas a la longitud de la columna', {
      clientSourceMax: CLIENT_SOURCE_MAX,
      modelNameMax: MODEL_NAME_MAX,
    });
  }

  return {
    actorType: 'AI_AGENT',
    clientSource,
    modelName,
  };
}
