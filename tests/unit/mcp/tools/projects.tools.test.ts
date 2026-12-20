import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createProject,
  getProjectById,
  getProjectByPrefix,
  listProjects,
  softDeleteProject,
  updateProject,
} from '../../../../src/application/services/project.service.js';
import { ValidationError } from '../../../../src/domain/errors.js';
import type { Project } from '../../../../src/infrastructure/database/schema/index.js';
import { getActorContext } from '../../../../src/mcp/context.js';
import {
  formatProject,
  formatProjectList,
} from '../../../../src/mcp/format/project.format.js';
import { registerProjectsTools } from '../../../../src/mcp/tools/projects.tools.js';
import {
  createFakeServer,
  getText,
  type ToolHandler,
  ACTOR,
  VALID_UUID,
} from './shared.js';

/**
 * Tests de la capa MCP de proyectos.
 *
 * Estrategia:
 * - El servicio de aplicación se mockea: la tool no debe tocar PostgreSQL.
 * - Los formateadores se mockean con cadenas centinela para comprobar que se
 *   usa la salida formateada.
 * - `runTool` NO se mockea: así verificamos que los errores de dominio se
 *   traducen a `CallToolResult` con `isError: true` y formato `[CODE] mensaje`.
 *
 * `createFakeServer`, `getText`, `ToolHandler`, `ACTOR` y `VALID_UUID`
 * viven en `./shared.js` y se comparten con `tasks.tools.test.ts`.
 */

/*Los mock impiden que las funciones lleguen a ejecutarse realmente solo controla cuantas veces se llamaron y los argumentos*/
vi.mock('../../../../src/application/services/project.service.js', () => ({
  createProject: vi.fn(),
  getProjectById: vi.fn(),
  getProjectByPrefix: vi.fn(),
  softDeleteProject: vi.fn(),
  updateProject: vi.fn(),
  listProjects: vi.fn(),
}));

vi.mock('../../../../src/mcp/context.js', () => ({
  getActorContext: vi.fn(() => ({
    actorType: 'AI_AGENT',
    clientSource: 'test-client',
    modelName: null,
  })),
}));

vi.mock('../../../../src/mcp/format/project.format.js', () => ({
  formatProject: vi.fn(() => 'PROJECT_FORMATTED'),
  formatProjectList: vi.fn(() => 'PROJECT_LIST_FORMATTED'),
}));

const PROJECT_FIXTURE: Project = {
  id: VALID_UUID,
  keyPrefix: 'MCP',
  name: 'Project Management MCP',
  description: 'Servidor MCP local',
  status: 'ACTIVE',
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-02T00:00:00.000Z'),
  deletedAt: null,
  version: 3,
};

describe('projects.tools', () => {
  let handlers: Map<string, ToolHandler>;

  beforeEach(() => {
    // Se registran una sola vez por test para partir de un mapa limpio.
    const fake = createFakeServer();
    registerProjectsTools(fake.server);
    handlers = fake.tools;
  });

  describe('create_project', () => {
    it('delega en createProject con la entrada y el actor del contexto', async () => {
      vi.mocked(createProject).mockResolvedValue(PROJECT_FIXTURE);

      const handler = handlers.get('create_project');
      expect(handler).toBeDefined();

      const result = await handler!({ keyPrefix: 'MCP', name: 'Demo' });

      expect(createProject).toHaveBeenCalledTimes(1);
      expect(createProject).toHaveBeenCalledWith(
        { keyPrefix: 'MCP', name: 'Demo' },
        ACTOR,
      );
      expect(getActorContext).toHaveBeenCalled();
      expect(formatProject).toHaveBeenCalledWith(PROJECT_FIXTURE);
      expect(result.isError).toBeUndefined();
      expect(getText(result)).toBe('PROJECT_FORMATTED');
    });

    it('devuelve [VALIDATION_ERROR] cuando el servicio rechaza la entrada', async () => {
      vi.mocked(createProject).mockRejectedValue(
        new ValidationError('Prefijo duplicado'),
      );

      const handler = handlers.get('create_project');
      const result = await handler!({ keyPrefix: 'MCP', name: 'Demo' });

      expect(result.isError).toBe(true);
      expect(getText(result)).toBe('[VALIDATION_ERROR] Prefijo duplicado');
    });
  });

  describe('get_project', () => {
    it('busca por id con getProjectById', async () => {
      vi.mocked(getProjectById).mockResolvedValue(PROJECT_FIXTURE);

      const handler = handlers.get('get_project');
      const result = await handler!({ id: VALID_UUID });

      expect(getProjectById).toHaveBeenCalledWith(VALID_UUID);
      expect(getProjectByPrefix).not.toHaveBeenCalled();
      expect(getText(result)).toBe('PROJECT_FORMATTED');
    });

    it('busca por prefijo con getProjectByPrefix', async () => {
      vi.mocked(getProjectByPrefix).mockResolvedValue(PROJECT_FIXTURE);

      const handler = handlers.get('get_project');
      const result = await handler!({ keyPrefix: 'MCP' });

      expect(getProjectByPrefix).toHaveBeenCalledWith('MCP');
      expect(getProjectById).not.toHaveBeenCalled();
      expect(getText(result)).toBe('PROJECT_FORMATTED');
    });

    it('devuelve [VALIDATION_ERROR] si no hay identificador', async () => {
      const handler = handlers.get('get_project');
      const result = await handler!({});

      expect(result.isError).toBe(true);
      expect(getText(result)).toContain('[VALIDATION_ERROR]');
      expect(getProjectById).not.toHaveBeenCalled();
      expect(getProjectByPrefix).not.toHaveBeenCalled();
    });
  });

  describe('update_project', () => {
    it('devuelve [VALIDATION_ERROR] sin cambios y no llama al servicio', async () => {
      const handler = handlers.get('update_project');
      const result = await handler!({
        keyPrefix: 'MCP',
        expectedVersion: 3,
      });

      expect(result.isError).toBe(true);
      expect(getText(result)).toContain('[VALIDATION_ERROR]');
      expect(updateProject).not.toHaveBeenCalled();
    });

    it('delega en updateProject con identificador, versión y cambios definidos', async () => {
      vi.mocked(updateProject).mockResolvedValue(PROJECT_FIXTURE);

      const handler = handlers.get('update_project');
      const result = await handler!({
        id: VALID_UUID,
        expectedVersion: 3,
        name: 'Nuevo nombre',
        description: null,
        status: 'PAUSED',
      });

      expect(updateProject).toHaveBeenCalledTimes(1);
      expect(updateProject).toHaveBeenCalledWith(
        VALID_UUID,
        3,
        {
          name: 'Nuevo nombre',
          description: null,
          status: 'PAUSED',
        },
        ACTOR,
      );
      expect(getText(result)).toBe('PROJECT_FORMATTED');
    });
  });

  describe('delete_project', () => {
    it('delega en softDeleteProject y antepone el mensaje de borrado', async () => {
      vi.mocked(softDeleteProject).mockResolvedValue(PROJECT_FIXTURE);

      const handler = handlers.get('delete_project');
      const result = await handler!({ keyPrefix: 'MCP', expectedVersion: 3 });

      expect(softDeleteProject).toHaveBeenCalledWith('MCP', 3, ACTOR);
      expect(getText(result)).toContain('Proyecto eliminado correctamente');
      expect(getText(result)).toContain('PROJECT_FORMATTED');
    });
  });

  describe('list_projects', () => {
    it('delega en listProjects y formatea el listado', async () => {
      vi.mocked(listProjects).mockResolvedValue([PROJECT_FIXTURE]);

      const handler = handlers.get('list_projects');
      const result = await handler!({ status: 'ACTIVE', limit: 10 });

      expect(listProjects).toHaveBeenCalledWith({ status: 'ACTIVE', limit: 10 });
      expect(formatProjectList).toHaveBeenCalledWith([PROJECT_FIXTURE]);
      expect(getText(result)).toBe('PROJECT_LIST_FORMATTED');
    });
  });
});
