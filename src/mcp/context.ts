import type { ActorContext } from '../domain/types.js';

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
 * Este archivo es infraestructura de contexto: no valida con Zod porque no
 * recibe datos del cliente MCP, solo lee `process.env`.
 */
export function getActorContext(): ActorContext {
  // `.trim()` evita valores accidentales con espacios al copiar la config.
  const clientSource = process.env.MCP_CLIENT_NAME?.trim() || 'unknown-client';
  const modelName = process.env.MCP_MODEL_NAME?.trim() || null;

  return {
    actorType: 'AI_AGENT',
    clientSource,
    modelName,
  };
}
