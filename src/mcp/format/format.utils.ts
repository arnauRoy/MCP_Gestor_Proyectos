/**
 * Helpers compartidos por los formateadores Markdown de `src/mcp/format/`.
 *
 * Se extraen aquí para que `task.format.ts` y `project.format.ts` produzcan
 * fechas y truncados idénticos sin duplicar código. Son funciones puras: no
 * tocan la base de datos ni escriben en stdout.
 */

/** Límite común para descripciones: evita inundar el contexto del modelo. */
export const MAX_DESCRIPTION_CHARS = 600;

/** Normaliza espacios/saltos de línea y recorta con puntos suspensivos. */
export function truncate(text: string, maxChars: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();

  return clean.length <= maxChars ? clean : `${clean.slice(0, maxChars - 1)}…`;
}

/** `2026-11-28` (día, en UTC). */
export function formatDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** `2026-11-28 10:30Z` (minuto, en UTC) para marcas de auditoría. */
export function formatMoment(date: Date): string {
  return `${date.toISOString().slice(0, 16).replace('T', ' ')}Z`;
}
