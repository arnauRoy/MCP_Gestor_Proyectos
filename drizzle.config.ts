import { config as loadEnv } from 'dotenv';
import { defineConfig } from 'drizzle-kit';
import { z } from 'zod';

// drizzle-kit se ejecuta desde la raíz del proyecto (npm scripts), así que el
// .env se busca en process.cwd(). `quiet: true` evita el banner de dotenv.
loadEnv({ quiet: true });

const envSchema = z.object({
  DATABASE_URL: z
    .string('DATABASE_URL es obligatoria: copia .env.example a .env')
    .min(1, 'DATABASE_URL no puede estar vacía')
    .refine((value) => /^postgres(ql)?:\/\//.test(value), {
      message: 'DATABASE_URL debe empezar por postgresql:// o postgres://',
    }),
});

const env = envSchema.safeParse(process.env);

if (!env.success) {
  // drizzle-kit corre en un proceso CLI: aquí stderr sí es el canal correcto.
  console.error(
    '❌ Configuración inválida en .env:',
    env.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
  );
  process.exit(1);
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/infrastructure/database/schema/index.ts',
  out: './drizzle',
  dbCredentials: {
    url: env.data.DATABASE_URL,
  },
  // Muestra el SQL y los cambios detectados durante generate/push.
  verbose: true,
  // Pide confirmación ante operaciones potencialmente destructivas.
  strict: true,
});
