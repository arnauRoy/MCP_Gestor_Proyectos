/**
 * Punto de entrada provisional de la Fase 0.
 *
 * La Fase 2 sustituirá este bootstrap por la inicialización del servidor MCP
 * con transporte STDIO. Mientras tanto sirve para comprobar que `build` y
 * `start` funcionan con el ESM generado.
 *
 * stdout está reservado al protocolo JSON-RPC: aquí solo se escribe en stderr.
 */
import { logger } from './infrastructure/logging/logger.js';

logger.info('devhub: bootstrap Fase 0 OK (servidor MCP se conectará en Fase 2)');
