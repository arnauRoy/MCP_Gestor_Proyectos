import { config as loadEnv } from 'dotenv';//Carga las variables de entorno
import { drizzle } from 'drizzle-orm/node-postgres';//Para consultas y metodos de la bd con TS
import { Pool } from 'pg';//driver PosgreSQL
import { z } from 'zod';//Valida datos en tiempo de ejecucion
import { logger } from '../logging/logger.js';
import * as schema from './schema/index.js';

/**
 * Carga de .env robusta.
 *
 * - No se usa `import 'dotenv/config'` porque busca el .env en process.cwd():
 *   los clientes MCP (Claude Desktop, Cursor, VS Code) pueden lanzar el proceso
 *   desde otro directorio.
 * - `quiet: true` es OBLIGATORIO: dotenv v17+ escribe un banner por stdout por
 *   defecto y eso corrompería el canal JSON-RPC del transporte STDIO.
 * - La ruta se resuelve respecto a este archivo: funciona igual desde src/ (tsx)
 *   y desde dist/ (build), ya que ambos están a 3 niveles de la raíz.
 */
loadEnv({ path: new URL('../../../.env', import.meta.url), quiet: true });//Busca el archivo .env y lo carga
//quiet:true evita que muestre un mensaje de confirmacion

const envSchema = z.object({
  DATABASE_URL: z
    .string('DATABASE_URL es obligatoria (cópiala de .env.example a .env)')//tiene que tener un string
    .min(1, 'DATABASE_URL no puede estar vacía')//minimo 1 caracter
    .refine((value) => /^postgres(ql)?:\/\//.test(value), {//La expresión regular comprueba que la dirección comience por:- postgres:// o postgresql://
      message:
        'DATABASE_URL debe empezar por postgresql:// (o postgres://); revisa el formato en .env.example',
    }),
});

const parsedEnv = envSchema.safeParse(process.env);//procces objeto de Node.js con informacion del proceso actual de Node

if (!parsedEnv.success) {
  const detalle = parsedEnv.error.issues
    .map((issue) => `${issue.path.join('.') || '(raíz)'}: ${issue.message}`)
    .join(' | ');

  // Fallo rápido y ruidoso: sin base de datos no hay servidor útil.
  const error = new Error(`Configuración de entorno inválida → ${detalle}`);
  logger.error('No se pudo leer la configuración de la base de datos', {
    detalle,
  });
  throw error;
}

export const pool = new Pool({//crea el puente de connexion
  connectionString: parsedEnv.data.DATABASE_URL,
  max: 10,//conexiones maximas
  idleTimeoutMillis: 30_000,//conexion inactiva durante 30s se cierra
  connectionTimeoutMillis: 5_000,//tiempo de espera de connexion antes de recibir error
  // Aparece en pg_stat_activity: identifica al servidor frente a psql/backups.
  application_name: 'devhub-mcp',
});

// Un error en un cliente idle del pool no debe tumbar el proceso: se registra.
pool.on('error', (error) => {//escucha eventos de errores y despues los lanza controlados
  logger.error('Error inesperado en un cliente inactivo del pool PostgreSQL', {
    error: error.message,
  });
});

/**
 * Instancia única de Drizzle para todo el proceso.
 * Con `schema` se habilitan las queries relacionales tipadas (db.query.*).
 */
export const db = drizzle(pool, { schema });//crea el objeto db, a partir de las connexiones y la interfaz drizle para consultas TS, ademas del esquema de tablas

export type Database = typeof db;//Si todo funciona exporta la connexion y la interfaz de la bd

/** Cierre ordenado del pool (SIGINT/SIGTERM o final de scripts). */
export async function closeDb(): Promise<void> {
  await pool.end();
  /*
    Esta instrucción le dice al pool que debe cerrarse:
    1. Deja de aceptar nuevas solicitudes de conexión.
    2. Espera a que las conexiones que están ocupadas terminen de utilizarse.
    3. Cierra las conexiones del pool.
    4. Resuelve la promesa cuando el cierre ha terminado.
   */
}
