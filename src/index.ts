/**
 * Punto de entrada provisional de la Fase 0.
 *
 * La Fase 2 sustituirá este bootstrap por la inicialización del servidor MCP
 * con transporte STDIO. Mientras tanto sirve para comprobar que `build` y
 * `start` funcionan con el ESM generado.
 *
 * stdout está reservado al protocolo JSON-RPC: aquí solo se escribe en stderr.
 */
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { closeDb } from './infrastructure/database/connection.js';
import { logger } from './infrastructure/logging/logger.js';
import { createMcpServer } from './mcp/server.js';

async function main(): Promise<void> {
  const server = createMcpServer();
  const transport = new StdioServerTransport();

  const shutdown = async (signal: string): Promise<void> => {
    logger.info(`Señal ${signal} recibida, cerrando servidor MCP...`);
    await server.close();
    await closeDb();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await server.connect(transport);
  logger.info('Servidor MCP devhub conectado por stdio');
}

main().catch((error: unknown) => {
  logger.error('Error fatal al iniciar el servidor MCP', {
    error: error instanceof Error ? error.message : String(error),
  });
  process.exit(1);
});