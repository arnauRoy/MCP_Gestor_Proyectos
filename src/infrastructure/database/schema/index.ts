// Punto único de exportación del esquema (lo consume drizzle.config.ts y la conexión).
// Se usan rutas con extensión .js por moduleResolution NodeNext (ESM).
export * from './enums.js';
export * from './projects.js';
export * from './tasks.js';
export * from './comments.js';
export * from './history.js';
