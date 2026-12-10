import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

import {
  createTask,
  getTaskById,
  getTaskByKey,
  listTasks,
  softDeleteTask,
  updateTask,
} from '../../../../application/services/task.service.js';
import { ValidationError } from '../../../../domain/errors.js';
import type { Task } from '../../../../infrastructure/database/schema/index.js';
import { getActorContext } from '../../../../mcp/context.js';
import {
  formatTask,
  formatTaskList,
} from '../../../../mcp/format/task.format.js';
import { registerTasksTools } from '../../../../mcp/tools/tasks.tools.js';

/**
 * Tests de la capa MCP de tareas.
 *
 * Mismo criterio que `projects.tools.test.ts`: servicios, contexto y
 * formateadores mockeados; `runTool` real para comprobar la traducción de
 * errores de dominio a `CallToolResult`.
 */

vi.mock('../../../../application/services/task.service.js', () => ({
  createTask: vi.fn(),
  getTaskById: vi.fn(),
  getTaskByKey: vi.fn(),
  softDeleteTask: vi.fn(),
  listTasks: vi.fn(),
  updateTask: vi.fn(),
}));

vi.mock('../../../../mcp/context.js', () => ({
  getActorContext: vi.fn(() => ({
    actorType: 'AI_AGENT',
    clientSource: 'test-client',
    modelName: null,
  })),
}));

vi.mock('../../../../mcp/format/task.format.js', () => ({
  formatTask: vi.fn(() => 'TASK_FORMATTED'),
  formatTaskList: vi.fn(() => 'TASK_LIST_FORMATTED'),
}));

const ACTOR = {
  actorType: 'AI_AGENT',
  clientSource: 'test-client',
  modelName: null,
} as const;

const VALID_UUID = '11111111-1111-4111-8111-111111111111';
const PROJECT_UUID = '22222222-2222-4222-8222-222222222222';

const TASK_FIXTURE: Task = {
  id: VALID_UUID,
  projectId: PROJECT_UUID,
  shortKey: 'MCP-1',
  taskNumber: 1,
  title: 'Configurar esquema Drizzle',
  description: 'Definir tablas de la Fase 1A',
  status: 'IN_PROGRESS',
  priority: 'HIGH',
  handoffNote: 'Falta el índice FTS',
  assignedTo: 'ana',
  source: 'test-client',
  estimatedHours: '3.50',
  dueDate: new Date('2026-12-31T23:59:59.000Z'),
  completedAt: null,
  version: 2,
  searchVector: null,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-02T00:00:00.000Z'),
  deletedAt: null,
};

type ToolHandler = (input: unknown) => Promise<CallToolResult>;

function createFakeServer(): {
  server: McpServer;
  tools: Map<string, ToolHandler>;
} {
  const tools = new Map<string, ToolHandler>();

  const fakeServer = {
    registerTool: (name: string, _config: unknown, handler: ToolHandler) => {
      tools.set(name, handler);
    },
  } as unknown as McpServer;

  return { server: fakeServer, tools };
}

function getText(result: CallToolResult): string {
  const block = result.content[0];

  if (block === undefined || block.type !== 'text') {
    throw new Error('La respuesta de la tool no contiene un bloque de texto');
  }

  return block.text;
}

describe('tasks.tools', () => {
  let handlers: Map<string, ToolHandler>;

  beforeEach(() => {
    const fake = createFakeServer();
    registerTasksTools(fake.server);
    handlers = fake.tools;
  });

  describe('create_task', () => {
    it('convierte estimatedHours a string y dueDate a Date antes de delegar', async () => {
      vi.mocked(createTask).mockResolvedValue(TASK_FIXTURE);

      const dueDate = '2026-12-31T23:59:59.000Z';
      const handler = handlers.get('create_task');

      const result = await handler!({
        projectKey: 'MCP',
        title: 'Nueva tarea',
        estimatedHours: 3.5,
        dueDate,
      });

      expect(createTask).toHaveBeenCalledTimes(1);
      expect(createTask).toHaveBeenCalledWith(
        {
          projectKey: 'MCP',
          title: 'Nueva tarea',
          estimatedHours: '3.5',
          dueDate: new Date(dueDate),
        },
        ACTOR,
      );
      expect(getActorContext).toHaveBeenCalled();
      expect(formatTask).toHaveBeenCalledWith(TASK_FIXTURE);
      expect(result.isError).toBeUndefined();
      expect(getText(result)).toBe('TASK_FORMATTED');
    });

    it('no envía estimatedHours ni dueDate si no se indican', async () => {
      vi.mocked(createTask).mockResolvedValue(TASK_FIXTURE);

      const handler = handlers.get('create_task');
      await handler!({ projectId: PROJECT_UUID, title: 'Nueva tarea' });

      expect(createTask).toHaveBeenCalledWith(
        {
          projectId: PROJECT_UUID,
          title: 'Nueva tarea',
          estimatedHours: undefined,
          dueDate: undefined,
        },
        ACTOR,
      );
    });

    it('devuelve [VALIDATION_ERROR] cuando el servicio rechaza la entrada', async () => {
      vi.mocked(createTask).mockRejectedValue(
        new ValidationError('El título de la tarea no puede estar vacío'),
      );

      const handler = handlers.get('create_task');
      const result = await handler!({ projectKey: 'MCP', title: '   ' });

      expect(result.isError).toBe(true);
      expect(getText(result)).toBe(
        '[VALIDATION_ERROR] El título de la tarea no puede estar vacío',
      );
    });
  });

  describe('update_task', () => {
    it('devuelve [VALIDATION_ERROR] sin cambios y no llama al servicio', async () => {
      const handler = handlers.get('update_task');
      const result = await handler!({ shortKey: 'MCP-1', expectedVersion: 2 });

      expect(result.isError).toBe(true);
      expect(getText(result)).toContain('[VALIDATION_ERROR]');
      expect(updateTask).not.toHaveBeenCalled();
    });

    it('delega en updateTask con cambios normalizados (horas y fecha)', async () => {
      vi.mocked(updateTask).mockResolvedValue(TASK_FIXTURE);

      const dueDate = '2027-01-15T00:00:00.000Z';
      const handler = handlers.get('update_task');

      const result = await handler!({
        shortKey: 'MCP-1',
        expectedVersion: 2,
        status: 'DONE',
        handoffNote: null,
        estimatedHours: 4,
        dueDate,
      });

      expect(updateTask).toHaveBeenCalledTimes(1);
      expect(updateTask).toHaveBeenCalledWith(
        'MCP-1',
        2,
        {
          status: 'DONE',
          handoffNote: null,
          estimatedHours: '4',
          dueDate: new Date(dueDate),
        },
        ACTOR,
      );
      expect(getText(result)).toBe('TASK_FORMATTED');
    });
  });

  describe('get_task', () => {
    it('busca por id con getTaskById', async () => {
      vi.mocked(getTaskById).mockResolvedValue(TASK_FIXTURE);

      const handler = handlers.get('get_task');
      const result = await handler!({ id: VALID_UUID });

      expect(getTaskById).toHaveBeenCalledWith(VALID_UUID);
      expect(getTaskByKey).not.toHaveBeenCalled();
      expect(getText(result)).toBe('TASK_FORMATTED');
    });

    it('busca por shortKey con getTaskByKey', async () => {
      vi.mocked(getTaskByKey).mockResolvedValue(TASK_FIXTURE);

      const handler = handlers.get('get_task');
      const result = await handler!({ shortKey: 'MCP-1' });

      expect(getTaskByKey).toHaveBeenCalledWith('MCP-1');
      expect(getTaskById).not.toHaveBeenCalled();
      expect(getText(result)).toBe('TASK_FORMATTED');
    });

    it('devuelve [VALIDATION_ERROR] si no hay identificador', async () => {
      const handler = handlers.get('get_task');
      const result = await handler!({});

      expect(result.isError).toBe(true);
      expect(getText(result)).toContain('[VALIDATION_ERROR]');
      expect(getTaskById).not.toHaveBeenCalled();
      expect(getTaskByKey).not.toHaveBeenCalled();
    });
  });

  describe('delete_task', () => {
    it('delega en softDeleteTask y antepone el mensaje de borrado', async () => {
      vi.mocked(softDeleteTask).mockResolvedValue(TASK_FIXTURE);

      const handler = handlers.get('delete_task');
      const result = await handler!({ shortKey: 'MCP-1', expectedVersion: 2 });

      expect(softDeleteTask).toHaveBeenCalledWith('MCP-1', 2, ACTOR);
      expect(getText(result)).toContain('Tarea eliminada correctamente');
      expect(getText(result)).toContain('TASK_FORMATTED');
    });
  });

  describe('list_tasks', () => {
    it('delega en listTasks y formatea el listado', async () => {
      vi.mocked(listTasks).mockResolvedValue([TASK_FIXTURE]);

      const handler = handlers.get('list_tasks');
      const result = await handler!({
        projectKey: 'MCP',
        status: 'IN_PROGRESS',
        limit: 20,
      });

      expect(listTasks).toHaveBeenCalledWith({
        projectKey: 'MCP',
        status: 'IN_PROGRESS',
        limit: 20,
      });
      expect(formatTaskList).toHaveBeenCalledWith([TASK_FIXTURE]);
      expect(getText(result)).toBe('TASK_LIST_FORMATTED');
    });
  });
});
