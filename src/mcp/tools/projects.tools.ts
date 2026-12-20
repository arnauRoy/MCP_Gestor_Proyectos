import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  createProject,
  getProjectById,
  getProjectByPrefix,
  getProjectContext,
  restoreProject,
  softDeleteProject,
  updateProject,
  listProjects,
} from '../../application/services/project.service.js';
import { ValidationError } from '../../domain/errors.js';
import type { ProjectUpdateChanges } from '../../infrastructure/repositories/project.repository.js';
import { getActorContext } from '../context.js';
import { runTool } from '../errors.js';
import { formatProject, formatProjectList, formatProjectContext } from '../format/project.format.js';
import { 
  getProjectSchema, 
  createProjectSchema,
  updateProjectSchema,
  deleteProjectSchema,
  listProjectsSchema,
  restoreProjectSchema,
  getProjectContextSchema,
  NO_CHANGES_MESSAGE,
  IDENTIFIER_MESSAGE  
} from '../schemas/project.schema.js';
import {pickIdentifier} from '../schemas/shared.schema.js';

/**
 * Tools de proyectos (Fase 1A).
 *
 * Reglas de esta capa:
 * - Solo valida con Zod y llama a `project.service`; la lógica vive en la capa
 *   de aplicación.
 * - Los límites de longitud replican el esquema PostgreSQL (plan §8.2) para
 *   que el error llegue antes que el de la base de datos: `keyPrefix`
 *   varchar(8) y `name` varchar(200).
 * - Las tools de escritura usan `expectedVersion` (bloqueo optimista, §8.3).
 * - `keyPrefix` es inmutable: no forma parte de los campos actualizables, solo
 *   del identificador.
 */

type ProjectChangesInput = {
  name?: string | undefined;
  description?: string | null | undefined;
  status?: ProjectUpdateChanges['status'];
};

/**
 * Construye `ProjectUpdateChanges` SOLO con claves presentes en la entrada.
 *
 * Por qué no usar `...rest`: inyectar `description: undefined` o `name:
 * undefined` haría que Drizzle intentara escribir esas columnas (o que un
 * futuro repo las interpretara como "limpiar"). Aquí "ausente" significa "no
 * tocar", y `null` significa "limpiar" (solo en `description`).
 */
function buildProjectUpdateChanges(
  input: ProjectChangesInput,
): ProjectUpdateChanges {
  const changes: ProjectUpdateChanges = {};

  if (input.name !== undefined) changes.name = input.name;
  if (input.description !== undefined) changes.description = input.description;
  if (input.status !== undefined) changes.status = input.status;

  return changes;
}

export function registerProjectsTools(server: McpServer): void {
  server.registerTool(
    'create_project',
    {
      description:
        'Crea un nuevo proyecto. `keyPrefix` es único (máx. 8 caracteres, solo letras y números) y se normaliza a mayúsculas; las tareas usarán ese prefijo en su clave corta (ej. MCP-1). El estado por defecto es ACTIVE.',
      inputSchema: createProjectSchema,
    },
    (input) =>
      runTool(async () => {
        const project = await createProject(input, getActorContext());

        return formatProject(project);
      }),
  );

  server.registerTool(
    'get_project',
    {
      description:
        'Obtiene el detalle de un proyecto por su UUID (`id`) o por su prefijo (`keyPrefix`, ej. "MCP"). Indica exactamente uno de los dos; son excluyentes.',
      inputSchema: getProjectSchema,
    },
    (input) =>
      runTool(async () => {
        // Rama directa: sin consulta extra para resolver el identificador.
        if (input.id !== undefined) {
          return formatProject(await getProjectById(input.id));
        }

        if (input.keyPrefix !== undefined) {
          return formatProject(await getProjectByPrefix(input.keyPrefix));
        }

        throw new ValidationError(IDENTIFIER_MESSAGE);
      }),
  );

  server.registerTool(
    'update_project',
    {
      description:
        'Actualiza un proyecto existente. Identifícalo con `id` (UUID) o `keyPrefix` (ej. MCP), exactamente uno; son excluyentes. Requiere `expectedVersion`, que viene de `get_project` (bloqueo optimista); si hay conflicto, vuelve a leer el proyecto. `keyPrefix` es inmutable. Usa `description: null` para limpiar la descripción.',
      inputSchema: updateProjectSchema,
    },
    (input) =>
      runTool(async () => {
        const changes = buildProjectUpdateChanges(input);

        // Guard de "sin cambios" ANTES de resolver el identificador: así una
        // llamada inválida no genera una consulta a PostgreSQL.
        if (Object.keys(changes).length === 0) {
          throw new ValidationError(NO_CHANGES_MESSAGE);
        }
        const identifier=pickIdentifier(input.id,input.keyPrefix,IDENTIFIER_MESSAGE);
        const updated = await updateProject(
          identifier,
          input.expectedVersion,
          changes,
          getActorContext(),
        );

        return formatProject(updated);
      }),
  );

  server.registerTool(
    'delete_project',
    {
      description:
        'Elimina (soft delete) un proyecto existente. Identifícalo con `id` (UUID) o `keyPrefix` (ej. MCP), exactamente uno; son excluyentes. Requiere `expectedVersion`, que viene de `get_project`, para evitar borrar sobre cambios concurrentes.',
      inputSchema: deleteProjectSchema,
    },
    (input) =>
      runTool(async () => {
        const identifier=pickIdentifier(input.id,input.keyPrefix,IDENTIFIER_MESSAGE);
        const deleted = await softDeleteProject(
          identifier,
          input.expectedVersion,
          getActorContext(),
        );

        return `Proyecto eliminado correctamente:\n${formatProject(deleted)}`;
      }),
       
  );

  server.registerTool(
    'restore_project',
    {
      description:
        'Restaura un proyecto eliminado lógicamente. Identifícalo con `id` (UUID) o `keyPrefix` (ej. MCP), exactamente uno; son excluyentes. Requiere `expectedVersion`, que viene de `get_project`, para evitar restaurar sobre cambios concurrentes. Solo se puede restaurar si el proyecto está borrado lógicamente.',
      inputSchema: restoreProjectSchema,
    },
    (input) =>
      runTool(async () => {
        const identifier=pickIdentifier(input.id,input.keyPrefix,IDENTIFIER_MESSAGE);
        const restored = await restoreProject(
          identifier,
          input.expectedVersion,
          getActorContext(),
        );

        return `Proyecto restaurado correctamente:\n${formatProject(restored)}`;
      }),
       
  );

  server.registerTool(
    'list_projects',
    {
      description:
      'Lista los proyectos existentes (excluyendo eliminados). Todos los parámetros son opcionales: permite filtrar por `status` y limitar resultados (`limit`, por defecto 50, máximo 100).',
      inputSchema: listProjectsSchema,
    },
    (input) =>
      runTool(async () => {
        
        const projects=await listProjects(input)
        return formatProjectList(projects);
      }),
      
  );

  server.registerTool(
    'get_project_context',
    {
      description:
        'Devuelve el contexto completo de un proyecto: conteo de tareas por estado, última nota de relevo, tareas bloqueadas y historial reciente. Identifícalo con `id` (UUID) o `keyPrefix` (ej. MCP), exactamente uno; son excluyentes.',
      inputSchema: getProjectContextSchema,
    },
    (input) =>
      runTool(async () => {
        const identifier=pickIdentifier(input.id,input.keyPrefix,IDENTIFIER_MESSAGE);
        const context = await getProjectContext(identifier, getActorContext());

        return formatProjectContext(context);
      }),
      
  );
}
