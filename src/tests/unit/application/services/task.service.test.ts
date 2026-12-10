import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createTask,
  getTaskById,
  getTaskByKey,
  listTasks,
  softDeleteTask,
  updateTask,
} from '../../../../application/services/task.service.js';
import { getProjectByPrefix } from '../../../../application/services/project.service.js';
import {
  NotFoundError,
  ValidationError,
  VersionConflictError,
} from '../../../../domain/errors.js';
import { db } from '../../../../infrastructure/database/connection.js';
import type {
  NewHistoryEntry,
  Project,
  Task,
} from '../../../../infrastructure/database/schema/index.js';
import { findProjectById } from '../../../../infrastructure/repositories/project.repository.js';
import {
  createTaskRepo,
  findTaskById,
  findTaskByKey,
  findTasks,
  getNextNumber,
  softDeleteWithOptimisticLock,
  updateWithOptimisticLock,
} from '../../../../infrastructure/repositories/tasks.repository.js';
import { createHistoryRepo } from '../../../../infrastructure/repositories/history.repository.js';

/**
 * Tests de la lógica de negocio de tareas.
 *
 * Se mockean `db.transaction`, los repositorios y la resolución de proyecto por
 * prefijo (`getProjectByPrefix`). `isUniqueViolation` se deja real: los tests
 * lanzan `{ code: '23505' }` para comprobar la traducción a `ValidationError`.
 */

vi.mock('../../../../infrastructure/database/connection.js', () => ({
  db: { transaction: vi.fn() },
}));

vi.mock('../../../../infrastructure/repositories/tasks.repository.js', () => ({
  createTaskRepo: vi.fn(),
  findTaskById: vi.fn(),
  findTaskByKey: vi.fn(),
  getNextNumber: vi.fn(),
  updateWithOptimisticLock: vi.fn(),
  softDeleteWithOptimisticLock: vi.fn(),
  findTasks: vi.fn(),
}));

vi.mock('../../../../infrastructure/repositories/project.repository.js', () => ({
  findProjectById: vi.fn(),
}));

vi.mock('../../../../infrastructure/repositories/history.repository.js', () => ({
  createHistoryRepo: vi.fn(),
}));

vi.mock('../../../../application/services/project.service.js', () => ({
  getProjectByPrefix: vi.fn(),
}));

const ACTOR = {
  actorType: 'AI_AGENT',
  clientSource: 'test-client',
  modelName: null,
} as const;

const TASK_UUID = '11111111-1111-4111-8111-111111111111';
const PROJECT_UUID = '22222222-2222-4222-8222-222222222222';

const TX = {};

const transactionMock = db.transaction as unknown as ReturnType<typeof vi.fn>;

function mockTransaction(): void {
  transactionMock.mockImplementation(
    async (callback: (tx: unknown) => Promise<unknown>) => callback(TX),
  );
}

const PROJECT: Project = {
  id: PROJECT_UUID,
  keyPrefix: 'MCP',
  name: 'Project Management MCP',
  description: null,
  status: 'ACTIVE',
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-02T00:00:00.000Z'),
  deletedAt: null,
  version: 1,
};

const BASE_TASK: Task = {
  id: TASK_UUID,
  projectId: PROJECT_UUID,
  shortKey: 'MCP-1',
  taskNumber: 1,
  title: 'Configurar esquema Drizzle',
  description: null,
  status: 'IN_PROGRESS',
  priority: 'HIGH',
  handoffNote: null,
  assignedTo: null,
  source: 'test-client',
  estimatedHours: null,
  dueDate: null,
  completedAt: null,
  version: 2,
  searchVector: null,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-02T00:00:00.000Z'),
  deletedAt: null,
};

function makeTask(overrides: Partial<Task> = {}): Task {
  return { ...BASE_TASK, ...overrides };
}

beforeEach(() => {
  vi.resetAllMocks();
  mockTransaction();
});

describe('task.service', () => {
  describe('createTask', () => {
    it('rechaza un título vacío antes de abrir transacción', async () => {
      await expect(
        createTask({ projectId: PROJECT_UUID, title: '   ' }, ACTOR),
      ).rejects.toBeInstanceOf(ValidationError);

      expect(transactionMock).not.toHaveBeenCalled();
    });

    it('rechaza indicar projectId y projectKey a la vez', async () => {
      await expect(
        createTask(
          {
            projectId: PROJECT_UUID,
            projectKey: 'MCP',
            title: 'Tarea ambigua',
          },
          ACTOR,
        ),
      ).rejects.toBeInstanceOf(ValidationError);

      expect(transactionMock).not.toHaveBeenCalled();
    });

    it('rechaza no indicar ni projectId ni projectKey', async () => {
      await expect(
        createTask({ title: 'Sin proyecto' }, ACTOR),
      ).rejects.toBeInstanceOf(ValidationError);

      expect(transactionMock).not.toHaveBeenCalled();
    });

    it('lanza NotFoundError si el proyecto no existe', async () => {
      vi.mocked(findProjectById).mockResolvedValue(null);

      await expect(
        createTask({ projectId: PROJECT_UUID, title: 'Tarea' }, ACTOR),
      ).rejects.toBeInstanceOf(NotFoundError);
    });

    it('crea la tarea con shortKey PREFIX-N, source fallback e historial CREATED', async () => {
      const created = makeTask({
        id: TASK_UUID,
        taskNumber: 7,
        shortKey: 'MCP-7',
        title: 'Hola',
        source: ACTOR.clientSource,
      });
      vi.mocked(getProjectByPrefix).mockResolvedValue(PROJECT);
      vi.mocked(findProjectById).mockResolvedValue(PROJECT);
      vi.mocked(getNextNumber).mockResolvedValue(7);
      vi.mocked(createTaskRepo).mockResolvedValue(created);
      vi.mocked(createHistoryRepo).mockResolvedValue({} as never);

      const result = await createTask(
        { projectKey: 'MCP', title: ' Hola ' },
        ACTOR,
      );

      expect(result).toBe(created);
      expect(getProjectByPrefix).toHaveBeenCalledWith('MCP');
      expect(findProjectById).toHaveBeenCalledWith(PROJECT_UUID, TX);
      expect(getNextNumber).toHaveBeenCalledWith(PROJECT_UUID, TX);
      expect(createTaskRepo).toHaveBeenCalledWith(
        {
          title: 'Hola',
          projectId: PROJECT_UUID,
          taskNumber: 7,
          shortKey: 'MCP-7',
          source: ACTOR.clientSource,
        },
        TX,
      );

      const expectedHistory: NewHistoryEntry = {
        entityType: 'TASK',
        entityId: created.id,
        entityKey: 'MCP-7',
        actorType: ACTOR.actorType,
        clientSource: ACTOR.clientSource,
        modelName: null,
        action: 'CREATED',
        summary: 'Tarea MCP-7 (Hola) creada en el proyecto MCP',
      };
      expect(createHistoryRepo).toHaveBeenCalledWith(expectedHistory, TX);
    });

    it('traduce una violación de unicidad (23505) a ValidationError', async () => {
      vi.mocked(findProjectById).mockResolvedValue(PROJECT);
      vi.mocked(getNextNumber).mockResolvedValue(3);
      vi.mocked(createTaskRepo).mockRejectedValue({ code: '23505' });

      await expect(
        createTask({ projectId: PROJECT_UUID, title: 'Tarea' }, ACTOR),
      ).rejects.toThrow(/clave o el número/i);
    });
  });

  describe('getTaskById', () => {
    it('lanza NotFoundError si no existe', async () => {
      vi.mocked(findTaskById).mockResolvedValue(null);

      await expect(getTaskById(TASK_UUID)).rejects.toBeInstanceOf(
        NotFoundError,
      );
    });

    it('devuelve la tarea encontrada', async () => {
      const task = makeTask();
      vi.mocked(findTaskById).mockResolvedValue(task);

      await expect(getTaskById(TASK_UUID)).resolves.toBe(task);
    });
  });

  describe('getTaskByKey', () => {
    it('normaliza la clave y lanza NotFoundError si no existe', async () => {
      vi.mocked(findTaskByKey).mockResolvedValue(null);

      await expect(getTaskByKey(' mcp-1 ')).rejects.toBeInstanceOf(
        NotFoundError,
      );
      expect(findTaskByKey).toHaveBeenCalledWith('MCP-1');
    });

    it('devuelve la tarea encontrada por clave', async () => {
      const task = makeTask();
      vi.mocked(findTaskByKey).mockResolvedValue(task);

      await expect(getTaskByKey('mcp-1')).resolves.toBe(task);
    });
  });

  describe('updateTask', () => {
    it('rechaza una actualización sin campos definidos', async () => {
      await expect(
        updateTask(TASK_UUID, 2, {}, ACTOR),
      ).rejects.toBeInstanceOf(ValidationError);

      expect(transactionMock).not.toHaveBeenCalled();
    });

    it('rechaza un título vacío tras trim', async () => {
      await expect(
        updateTask(TASK_UUID, 2, { title: '   ' }, ACTOR),
      ).rejects.toBeInstanceOf(ValidationError);

      expect(transactionMock).not.toHaveBeenCalled();
    });

    it('lanza NotFoundError si la tarea no existe', async () => {
      vi.mocked(findTaskById).mockResolvedValue(null);

      await expect(
        updateTask(TASK_UUID, 2, { title: 'Nuevo' }, ACTOR),
      ).rejects.toBeInstanceOf(NotFoundError);
    });

    it('lanza VersionConflictError si la versión no coincide', async () => {
      vi.mocked(findTaskById)
        .mockResolvedValueOnce(makeTask({ version: 2 }))
        .mockResolvedValueOnce(makeTask({ version: 3 }));
      vi.mocked(updateWithOptimisticLock).mockResolvedValue(null);

      await expect(
        updateTask(TASK_UUID, 2, { title: 'Nuevo' }, ACTOR),
      ).rejects.toBeInstanceOf(VersionConflictError);
    });

    it('actualiza, normaliza el título y registra historial UPDATED', async () => {
      const existing = makeTask({ version: 2 });
      const updated = makeTask({ title: 'Nuevo título', version: 3 });
      vi.mocked(findTaskById).mockResolvedValue(existing);
      vi.mocked(updateWithOptimisticLock).mockResolvedValue(updated);
      vi.mocked(createHistoryRepo).mockResolvedValue({} as never);

      const result = await updateTask(
        TASK_UUID,
        2,
        { title: '  Nuevo título  ' },
        ACTOR,
      );

      expect(result).toBe(updated);
      expect(updateWithOptimisticLock).toHaveBeenCalledWith(
        existing.id,
        2,
        { title: 'Nuevo título' },
        TX,
      );

      const expectedHistory: NewHistoryEntry = {
        entityType: 'TASK',
        entityId: updated.id,
        entityKey: updated.shortKey,
        actorType: ACTOR.actorType,
        clientSource: ACTOR.clientSource,
        modelName: null,
        action: 'UPDATED',
        summary: `Tarea ${updated.shortKey} (${updated.title}) actualizada`,
      };
      expect(createHistoryRepo).toHaveBeenCalledWith(expectedHistory, TX);
    });
  });

  describe('softDeleteTask', () => {
    it('lanza NotFoundError si la tarea no existe', async () => {
      vi.mocked(findTaskById).mockResolvedValue(null);

      await expect(
        softDeleteTask(TASK_UUID, 2, ACTOR),
      ).rejects.toBeInstanceOf(NotFoundError);
    });

    it('lanza VersionConflictError si la versión no coincide', async () => {
      vi.mocked(findTaskById)
        .mockResolvedValueOnce(makeTask({ version: 2 }))
        .mockResolvedValueOnce(makeTask({ version: 3 }));
      vi.mocked(softDeleteWithOptimisticLock).mockResolvedValue(null);

      await expect(
        softDeleteTask(TASK_UUID, 2, ACTOR),
      ).rejects.toBeInstanceOf(VersionConflictError);
    });

    it('borra la tarea y registra historial DELETED', async () => {
      const existing = makeTask({ version: 2 });
      const deleted = makeTask({
        version: 3,
        deletedAt: new Date('2026-02-01T00:00:00.000Z'),
      });
      vi.mocked(findTaskById).mockResolvedValue(existing);
      vi.mocked(softDeleteWithOptimisticLock).mockResolvedValue(deleted);
      vi.mocked(createHistoryRepo).mockResolvedValue({} as never);

      const result = await softDeleteTask(TASK_UUID, 2, ACTOR);

      expect(result).toBe(deleted);
      expect(softDeleteWithOptimisticLock).toHaveBeenCalledWith(
        existing.id,
        2,
        TX,
      );

      const expectedHistory: NewHistoryEntry = {
        entityType: 'TASK',
        entityId: deleted.id,
        entityKey: deleted.shortKey,
        actorType: ACTOR.actorType,
        clientSource: ACTOR.clientSource,
        modelName: null,
        action: 'DELETED',
        summary: `Tarea ${deleted.shortKey} (${deleted.title}) borrada`,
      };
      expect(createHistoryRepo).toHaveBeenCalledWith(expectedHistory, TX);
    });
  });

  describe('listTasks', () => {
    it('clampea el límite inferior a 1', async () => {
      vi.mocked(findTasks).mockResolvedValue([]);

      await listTasks({ limit: 0 });

      expect(findTasks).toHaveBeenCalledWith({ projectId: undefined, limit: 1 });
    });

    it('clampea el límite superior a 100', async () => {
      vi.mocked(findTasks).mockResolvedValue([]);

      await listTasks({ limit: 101 });

      expect(findTasks).toHaveBeenCalledWith({
        projectId: undefined,
        limit: 100,
      });
    });

    it('resuelve projectKey a projectId y aplica el límite por defecto', async () => {
      vi.mocked(getProjectByPrefix).mockResolvedValue(PROJECT);

      await listTasks({ projectKey: 'MCP' });

      expect(getProjectByPrefix).toHaveBeenCalledWith('MCP');
      expect(findTasks).toHaveBeenCalledWith({
        projectId: PROJECT_UUID,
        limit: 50,
      });
    });

    it('conserva los filtros y resuelve projectKey', async () => {
      vi.mocked(getProjectByPrefix).mockResolvedValue(PROJECT);

      await listTasks({
        projectKey: 'MCP',
        status: 'TODO',
        priority: 'HIGH',
        assignedTo: 'ana',
        limit: 10,
      });

      expect(findTasks).toHaveBeenCalledWith({
        status: 'TODO',
        priority: 'HIGH',
        assignedTo: 'ana',
        projectId: PROJECT_UUID,
        limit: 10,
      });
    });

    it('rechaza projectId y projectKey a la vez', async () => {
      await expect(
        listTasks({ projectId: PROJECT_UUID, projectKey: 'MCP' }),
      ).rejects.toBeInstanceOf(ValidationError);

      expect(findTasks).not.toHaveBeenCalled();
    });
  });
});
