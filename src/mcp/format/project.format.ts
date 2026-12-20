import type { Project } from '../../infrastructure/database/schema/index.js';
import { formatMoment, MAX_DESCRIPTION_CHARS, truncate } from './format.utils.js';
import type { ProjectContext } from '../../application/services/project.service.js';

/**
 * Formateador compacto de un proyecto para consumo por un LLM (plan §7.2).
 *
 * Mismo criterio que `formatTask`: Markdown corto en vez de JSON para gastar
 * menos tokens y ser más fácil de leer.
 *
 * Devuelve algo como:
 *
 *   [MCP] (ACTIVE | v3) Project Management MCP
 *   - id: 3f1b2c4d-…
 *   - descripción: …
 *   - creado: 2026-11-20 09:00Z | actualizado: 2026-11-27 18:12Z
 *
 * Los campos `null` se omiten por completo (una descripción ausente no aporta
 * nada). `borrado` solo aparece en proyectos con borrado lógico, que puede
 * interesar al listar la papelera. El UUID se incluye porque las futuras tools
 * de escritura lo usan como identificador estable.
 */
export function formatProject(project: Project): string {
  const lines: string[] = [
    `[${project.keyPrefix}] (${project.status} | v${project.version}) ${project.name}`,
    `- id: ${project.id}`,
  ];

  if (project.description !== null) {
    lines.push(`- descripción: ${truncate(project.description, MAX_DESCRIPTION_CHARS)}`);
  }

  lines.push(
    `- creado: ${formatMoment(project.createdAt)} | actualizado: ${formatMoment(project.updatedAt)}`,
  );

  if (project.deletedAt !== null) {
    lines.push(`- borrado: ${formatMoment(project.deletedAt)}`);
  }

  return lines.join('\n');
}

export function formatProjectList(projects: readonly Project[]): string {
  if (projects.length === 0) {
    return 'No se encontraron proyectos con los criterios indicados.';
  }

  const lines = projects.map(
    (p) => `- [${p.status}] ${p.keyPrefix} — ${p.name} (v${p.version}) | id: ${p.id}`,
  );

  return `Proyectos (${projects.length}):\n${lines.join('\n')}`;
}

/**
 * Formateador compacto del contexto de un proyecto (briefing) para un LLM.
 *
 * Devuelve algo como:
 *
 *   Contexto de proyecto [MCP] (ACTIVE | v3) Project Management MCP
 *   - id: 3f1b2c4d-…
 *   - Tareas: TODO 3 | IN_PROGRESS 2 | BLOCKED 1 | DONE 5 | …
 *   - Último relevo: "Pendiente de revisar la API" (2026-12-10 14:30Z)
 *   - Tareas bloqueadas: MCP-7 — Configurar DNS | MCP-12 — Revisar permisos
 *   - Historial reciente:
 *     • 2026-12-10 14:30Z — RESTORED — Proyecto restaurado
 *     • 2026-12-09 10:00Z — UPDATED — Proyecto actualizado
 */
export function formatProjectContext(context: ProjectContext): string {
  const { project, taskCounts, lastHandoffNote, blockedTasks, recentHistory } = context;

  const lines: string[] = [
    `Contexto de proyecto [${project.keyPrefix}] (${project.status} | v${project.version}) ${project.name}`,
    `- id: ${project.id}`,
  ];

  // Conteos por estado, solo los que tienen tareas.
  const countsPresent = Object.entries(taskCounts)
    .filter(([, c]) => c > 0)
    .map(([status, count]) => `${status} ${count}`)
    .join(' | ');
  lines.push(`- Tareas: ${countsPresent || '0'}`);

  if (lastHandoffNote !== null) {
    lines.push(`- Último relevo: "${truncate(lastHandoffNote, MAX_DESCRIPTION_CHARS)}"`);
  }

  if (blockedTasks.length > 0) {
    const blockedList = blockedTasks
      .map((t) => `${t.shortKey} — ${t.title}`)
      .join(' | ');
    lines.push(`- Tareas bloqueadas: ${blockedList}`);
  }

  if (recentHistory.length > 0) {
    lines.push('- Historial reciente:');
    for (const h of recentHistory) {
      lines.push(
        `• ${formatMoment(h.createdAt)} — ${h.action} — ${h.summary ?? '(sin resumen)'}`,
      );
    }
  }

  return lines.join('\n');
}
