/**
 * Logger mínimo de infraestructura.
 *
 * REGLA DEL PROYECTO: stdout queda reservado en exclusiva para el protocolo
 * JSON-RPC del transporte STDIO. Por eso aquí se escribe SIEMPRE en stderr.
 * Se mantiene una línea JSON por evento para que sea fácil de parsear y, más
 * adelante, se puede sustituir por Pino sin tocar el resto del código.
 */

//Clase encargada de registrar eventos por terminal
type LogLevel = 'info' | 'warn' | 'error';

type LogMeta = Record<string, unknown>;

function write(level: LogLevel, message: string, meta?: LogMeta): void {
  const entry: Record<string, unknown> = {
    level,
    time: new Date().toISOString(),
    msg: message,
  };
  if (meta !== undefined) {
    Object.assign(entry, meta);//Si tiene un objeto con mas datos los añade
  }
  process.stderr.write(`${JSON.stringify(entry)}\n`);//Usamos stderr para debug stdout es para la comunicacion mcp
}

export const logger = { 
  info(message: string, meta?: LogMeta): void {
    write('info', message, meta);
  },
  warn(message: string, meta?: LogMeta): void {
    write('warn', message, meta);
  },
  error(message: string, meta?: LogMeta): void {
    write('error', message, meta);
  },
};
