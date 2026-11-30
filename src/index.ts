import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { closeDb } from './infrastructure/database/connection.js';
import { logger } from './infrastructure/logging/logger.js';
import { createMcpServer } from './mcp/server.js';

async function main(): Promise<void> {
  const server = createMcpServer();
  const transport = new StdioServerTransport();

  // Idempotente: SIGINT y SIGTERM pueden llegar casi a la vez; solo el primer
  // cierre debe ejecutarse.
  let closing = false;

  const shutdown = async (signal: string): Promise<void> => {
    if (closing) return;
    closing = true;

    logger.info(`Señal ${signal} recibida, cerrando servidor MCP...`);

    try {
      await server.close();
      await closeDb();
    } catch (error: unknown) {
      logger.error('Error al cerrar el servidor MCP', {
        error: error instanceof Error ? error.message : String(error),
      });
      process.exitCode = 1;
      return;
    }

    // `process.exitCode` deja que Node vacíe stdout/stderr antes de terminar;
    // `process.exit(0)` podría truncar los logs finales.
    process.exitCode = 0;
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
