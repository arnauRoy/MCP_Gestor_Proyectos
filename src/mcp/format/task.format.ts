import type { Task } from '../../infrastructure/database/schema/index.js';
import {
  formatDay,
  formatMoment,
  MAX_DESCRIPTION_CHARS,
  truncate,
} from './format.utils.js';

/**
 * Tarea con su puntuación de relevancia (devuelta por `searchTasksRepository`).
 */
export type TaskWithScore = Task & { rank: number };

/**
 * Formateador compacto de una tarea para consumo por un LLM (plan §7.2).
 *
 * Por qué Markdown y no JSON:
 * - Evita repetir claves y campos `null` en cada respuesta (ahorra tokens).
 * - Un LLM lee mejor una ficha corta que un objeto con 15 propiedades.
 *
 * Se incluye el UUID interno porque las tools de escritura (`update_task`,
 * `delete_task`) lo aceptan y evita ambigüedades si la clave cambia.
 */

// Límites pensados para no inundar el contexto del modelo con textos enormes.
// `MAX_DESCRIPTION_CHARS` es compartido con `project.format.ts`.
const MAX_HANDOFF_CHARS = 300;

/**
 * Devuelve algo como:
 *
 *   [MCP-12] (IN_PROGRESS | HIGH | v3) Configurar esquema Drizzle
 *   - id: 3f1b2c4d-…
 *   - asignado: ana
 *   - estimación: 3.5 h
 *   - vence: 2026-11-30
 *   - relevo: "Falta el índice FTS"
 *   - descripción: …
 *   - creada: 2026-11-20 09:00Z | actualizada: 2026-11-27 18:12Z
 *
 * Los campos `null` se omiten por completo.
 */
export function formatTask(task: Task): string {
  const lines: string[] = [
    `[${task.shortKey}] (${task.status} | ${task.priority} | v${task.version}) ${task.title}`,
    `- id: ${task.id}`,
  ];

  if (task.assignedTo !== null) {
    lines.push(`- asignado: ${task.assignedTo}`);
  }

  if (task.estimatedHours !== null) {
    // Drizzle devuelve `numeric` como string ("3.50"); Number() quita ceros.
    lines.push(`- estimación: ${Number(task.estimatedHours)} h`);
  }

  if (task.dueDate !== null) {
    lines.push(`- vence: ${formatDay(task.dueDate)}`);
  }

  if (task.completedAt !== null) {
    lines.push(`- completada: ${formatDay(task.completedAt)}`);
  }

  if (task.handoffNote !== null) {
    lines.push(`- relevo: "${truncate(task.handoffNote, MAX_HANDOFF_CHARS)}"`);
  }

  if (task.description !== null) {
    lines.push(`- descripción: ${truncate(task.description, MAX_DESCRIPTION_CHARS)}`);
  }

  lines.push(
    `- creada: ${formatMoment(task.createdAt)} | actualizada: ${formatMoment(task.updatedAt)}`,
  );

  if (task.deletedAt !== null) {
    lines.push(`- borrado: ${formatMoment(task.deletedAt)}`);
  }

  return lines.join('\n');
}

export function formatTaskList(tasks: readonly Task[]): string {
  if (tasks.length === 0) {
    return 'No se encontraron tareas con los criterios indicados.';
  }

  const lines = tasks.map((t) => {
    const meta: string[] = [`v${t.version}`];

    if (t.assignedTo !== null) {
      meta.push(`asignado: ${t.assignedTo}`);
    }

    if (t.dueDate !== null) {
      meta.push(`vence: ${t.dueDate.toISOString().slice(0, 10)}`);
    }

    return `- [${t.status} | ${t.priority}] ${t.shortKey} — ${t.title} (${meta.join(' · ')}) | id: ${t.id}`;
  });

  return `Tareas (${tasks.length}):\n${lines.join('\n')}`;
}

/**
 * Formateador compacto de resultados de búsqueda FTS.
 *
 * Devuelve algo como:
 *
 *   Búsqueda "índice" (3 resultados):
 *   - [IN_PROGRESS | HIGH | v2 | score: 0.45] MCP-12 — Configurar esquema Drizzle | id: ...
 *     > Descripción: Crear el índice GIN para búsqueda full-text en español.
 *   - [TODO | MEDIUM | v1 | score: 0.30] MCP-5 — Documentar API | id: ...
 */
export function formatSearchResults(tasks: readonly TaskWithScore[], query: string): string {
  if (tasks.length === 0) {
    return `No se encontraron tareas que coincidan con "${query}".`;
  }

  const lines = tasks.map((t) => {
    const score = Number(t.rank).toFixed(2);
    const meta: string[] = [`v${t.version}`, `score: ${score}`];

    if (t.assignedTo !== null) {
      meta.push(`asignado: ${t.assignedTo}`);
    }

    if (t.dueDate !== null) {
      meta.push(`vence: ${t.dueDate.toISOString().slice(0, 10)}`);
    }

    const line = `- [${t.status} | ${t.priority}] ${t.shortKey} — ${t.title} (${meta.join(' · ')}) | id: ${t.id}`;

    if (t.description !== null) {
      return `${line}\n> ${truncate(t.description, MAX_DESCRIPTION_CHARS)}`;
    }

    return line;
  });

  return `Búsqueda "${query}" (${tasks.length} resultado${tasks.length !== 1 ? 's' : ''}):\n${lines.join('\n')}`;
}

/**
 * Formateador compacto de tareas siguientes (accionables) para un LLM.
 *
 * Devuelve algo como:
 *
 *   Tareas siguientes (3):
 *   - [IN_PROGRESS | URGENT | v2] MCP-12 — Configurar esquema Drizzle | id: …
 *   - [TODO | HIGH | v1] MCP-5 — Documentar API | id: …
 *   - [IN_REVIEW | MEDIUM | v3] MCP-9 — Revisar permisos | id: …
 */
export function formatNextTasks(tasks: readonly Task[]): string {
  if (tasks.length === 0) {
    return 'No hay tareas accionables pendientes.';
  }

  const lines = tasks.map((t) => {
    const meta: string[] = [`v${t.version}`];

    if (t.assignedTo !== null) {
      meta.push(`asignado: ${t.assignedTo}`);
    }

    if (t.dueDate !== null) {
      meta.push(`vence: ${t.dueDate.toISOString().slice(0, 10)}`);
    }

    return `- [${t.status} | ${t.priority}] ${t.shortKey} — ${t.title} (${meta.join(' · ')}) | id: ${t.id}`;
  });

  return `Tareas siguientes (${tasks.length}):\n${lines.join('\n')}`;
}
