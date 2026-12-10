import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createProject,
  getProjectById,
  getProjectByPrefix,
  listProjects,
  softDeleteProject,
  updateProject,
} from '../../../../application/services/project.service.js';
import {
  NotFoundError,
  ValidationError,
  VersionConflictError,
} from '../../../../domain/errors.js';
import { db } from '../../../../infrastructure/database/connection.js';
import type {
  NewHistoryEntry,
  Project,
} from '../../../../infrastructure/database/schema/index.js';
import {
  createProjectRepo,
  findProjectById,
  findProjectByPrefix,
  findProjects,
  softDeleteWithOptimisticLock,
  updateWithOptimisticLock,
} from '../../../../infrastructure/repositories/project.repository.js';
import { createHistoryRepo } from '../../../../infrastructure/repositories/history.repository.js';

/**
 * Tests de la lógica de negocio de proyectos.
 *
 * Se mockean `db.transaction`, los repositorios y `createHistoryRepo`. NO se
 * mockea `isUniqueViolation`: se lanza un error real `{ code: '23505' }` para
 * comprobar la traducción a `ValidationError`.
 */

vi.mock('../../../../infrastructure/database/connection.js', () => ({
  db: { transaction: vi.fn() },
}));

vi.mock('../../../../infrastructure/repositories/project.repository.js', () => ({
  createProjectRepo: vi.fn(),
  findProjectById: vi.fn(),
  findProjectByPrefix: vi.fn(),
  findProjects: vi.fn(),
  updateWithOptimisticLock: vi.fn(),
  softDeleteWithOptimisticLock: vi.fn(),
}));

vi.mock('../../../../infrastructure/repositories/history.repository.js', () => ({
  createHistoryRepo: vi.fn(),
}));

const ACTOR = {
  actorType: 'AI_AGENT',
  clientSource: 'test-client',
  modelName: null,
} as const;

const VALID_UUID = '11111111-1111-4111-8111-111111111111';

// Ejecutor falso compartido: la transacción real se sustituye por un objeto
// vacío para verificar que los repositorios reciben el `tx` de la transacción.
const TX = {};

const transactionMock = db.transaction as unknown as ReturnType<typeof vi.fn>;

function mockTransaction(): void {
  transactionMock.mockImplementation(
    async (callback: (tx: unknown) => Promise<unknown>) => callback(TX),
  );
}

const BASE_PROJECT: Project = {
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

function makeProject(overrides: Partial<Project> = {}): Project {
  return { ...BASE_PROJECT, ...overrides };
}

beforeEach(() => {
  vi.resetAllMocks();
  mockTransaction();
});

describe('project.service', () => {
  describe('createProject', () => {
    it('rechaza prefijo o nombre vacío', async () => {
      await expect(
        createProject({ keyPrefix: '   ', name: 'Proyecto' }, ACTOR),
      ).rejects.toBeInstanceOf(ValidationError);

      expect(findProjectByPrefix).not.toHaveBeenCalled();
      expect(createProjectRepo).not.toHaveBeenCalled();
    });

    it('rechaza un prefijo duplicado sin insertar', async () => {
      vi.mocked(findProjectByPrefix).mockResolvedValue(makeProject());

      await expect(
        createProject({ keyPrefix: 'mcp', name: 'Otro proyecto' }, ACTOR),
      ).rejects.toThrow(/duplicado/i);

      expect(findProjectByPrefix).toHaveBeenCalledWith('MCP', TX);
      expect(createProjectRepo).not.toHaveBeenCalled();
    });

    it('crea el proyecto y registra el historial CREATED', async () => {
      const created = makeProject({ name: 'Demo', version: 1 });
      vi.mocked(findProjectByPrefix).mockResolvedValue(null);
      vi.mocked(createProjectRepo).mockResolvedValue(created);
      vi.mocked(createHistoryRepo).mockResolvedValue({} as never);

      const result = await createProject(
        { keyPrefix: 'mcp', name: 'Demo' },
        ACTOR,
      );

      expect(result).toBe(created);
      expect(createProjectRepo).toHaveBeenCalledWith(
        { keyPrefix: 'MCP', name: 'Demo' },
        TX,
      );

      const expectedHistory: NewHistoryEntry = {
        entityType: 'PROJECT',
        entityId: created.id,
        entityKey: created.keyPrefix,
        actorType: ACTOR.actorType,
        clientSource: ACTOR.clientSource,
        modelName: null,
        action: 'CREATED',
        summary: `Proyecto ${created.keyPrefix} (${created.name}) creado`,
      };
      expect(createHistoryRepo).toHaveBeenCalledWith(expectedHistory, TX);
    });

    it('traduce una violación de unicidad (23505) a ValidationError', async () => {
      vi.mocked(findProjectByPrefix).mockResolvedValue(null);
      vi.mocked(createProjectRepo).mockRejectedValue({ code: '23505' });

      await expect(
        createProject({ keyPrefix: 'MCP', name: 'Demo' }, ACTOR),
      ).rejects.toThrow(/ya existe/i);
    });

    it('propaga los errores que no son de unicidad', async () => {
      const failure = new Error('Conexión perdida');
      vi.mocked(findProjectByPrefix).mockResolvedValue(null);
      vi.mocked(createProjectRepo).mockRejectedValue(failure);

      await expect(
        createProject({ keyPrefix: 'MCP', name: 'Demo' }, ACTOR),
      ).rejects.toBe(failure);
    });
  });

  describe('getProjectById', () => {
    it('lanza NotFoundError si no existe', async () => {
      vi.mocked(findProjectById).mockResolvedValue(null);

      await expect(getProjectById(VALID_UUID)).rejects.toBeInstanceOf(
        NotFoundError,
      );
    });

    it('devuelve el proyecto encontrado', async () => {
      const project = makeProject();
      vi.mocked(findProjectById).mockResolvedValue(project);

      await expect(getProjectById(VALID_UUID)).resolves.toBe(project);
    });
  });

  describe('getProjectByPrefix', () => {
    it('normaliza el prefijo y lanza NotFoundError si no existe', async () => {
      vi.mocked(findProjectByPrefix).mockResolvedValue(null);

      await expect(getProjectByPrefix('  mcp ')).rejects.toBeInstanceOf(
        NotFoundError,
      );
      expect(findProjectByPrefix).toHaveBeenCalledWith('MCP');
    });

    it('devuelve el proyecto encontrado por prefijo', async () => {
      const project = makeProject();
      vi.mocked(findProjectByPrefix).mockResolvedValue(project);

      await expect(getProjectByPrefix('mcp')).resolves.toBe(project);
    });
  });

  describe('updateProject', () => {
    it('rechaza una actualización sin cambios antes de abrir transacción', async () => {
      await expect(
        updateProject(VALID_UUID, 3, {}, ACTOR),
      ).rejects.toBeInstanceOf(ValidationError);

      expect(transactionMock).not.toHaveBeenCalled();
    });

    it('rechaza un nombre vacío tras trim', async () => {
      await expect(
        updateProject(VALID_UUID, 3, { name: '   ' }, ACTOR),
      ).rejects.toBeInstanceOf(ValidationError);

      expect(transactionMock).not.toHaveBeenCalled();
    });

    it('lanza NotFoundError si el proyecto no existe', async () => {
      vi.mocked(findProjectById).mockResolvedValue(null);

      await expect(
        updateProject(VALID_UUID, 3, { name: 'Nuevo' }, ACTOR),
      ).rejects.toBeInstanceOf(NotFoundError);
    });

    it('lanza VersionConflictError si la versión no coincide', async () => {
      const existing = makeProject({ version: 3 });
      vi.mocked(findProjectById)
        .mockResolvedValueOnce(existing)
        .mockResolvedValueOnce(makeProject({ version: 4 }));
      vi.mocked(updateWithOptimisticLock).mockResolvedValue(null);

      await expect(
        updateProject(VALID_UUID, 3, { name: 'Nuevo' }, ACTOR),
      ).rejects.toBeInstanceOf(VersionConflictError);
    });

    it('actualiza, normaliza el nombre y registra historial UPDATED', async () => {
      const existing = makeProject();
      const updated = makeProject({ name: 'Nuevo nombre', version: 4 });
      vi.mocked(findProjectById).mockResolvedValue(existing);
      vi.mocked(updateWithOptimisticLock).mockResolvedValue(updated);
      vi.mocked(createHistoryRepo).mockResolvedValue({} as never);

      const result = await updateProject(
        VALID_UUID,
        3,
        { name: '  Nuevo nombre  ' },
        ACTOR,
      );

      expect(result).toBe(updated);
      expect(updateWithOptimisticLock).toHaveBeenCalledWith(
        existing.id,
        3,
        { name: 'Nuevo nombre' },
        TX,
      );

      const expectedHistory: NewHistoryEntry = {
        entityType: 'PROJECT',
        entityId: updated.id,
        entityKey: updated.keyPrefix,
        actorType: ACTOR.actorType,
        clientSource: ACTOR.clientSource,
        modelName: null,
        action: 'UPDATED',
        summary: `Proyecto ${updated.keyPrefix} (${updated.name}) actualizado`,
      };
      expect(createHistoryRepo).toHaveBeenCalledWith(expectedHistory, TX);
    });

    it('resuelve el proyecto por prefijo cuando no es UUID', async () => {
      const existing = makeProject();
      vi.mocked(findProjectByPrefix).mockResolvedValue(existing);
      vi.mocked(updateWithOptimisticLock).mockResolvedValue(
        makeProject({ version: 4 }),
      );

      await updateProject(' mcp ', 3, { status: 'PAUSED' }, ACTOR);

      expect(findProjectByPrefix).toHaveBeenCalledWith('MCP', TX);
      expect(updateWithOptimisticLock).toHaveBeenCalledWith(
        existing.id,
        3,
        { status: 'PAUSED' },
        TX,
      );
    });
  });

  describe('softDeleteProject', () => {
    it('lanza NotFoundError si el proyecto no existe', async () => {
      vi.mocked(findProjectById).mockResolvedValue(null);

      await expect(
        softDeleteProject(VALID_UUID, 3, ACTOR),
      ).rejects.toBeInstanceOf(NotFoundError);
    });

    it('lanza VersionConflictError si la versión no coincide', async () => {
      vi.mocked(findProjectById)
        .mockResolvedValueOnce(makeProject({ version: 3 }))
        .mockResolvedValueOnce(makeProject({ version: 4 }));
      vi.mocked(softDeleteWithOptimisticLock).mockResolvedValue(null);

      await expect(
        softDeleteProject(VALID_UUID, 3, ACTOR),
      ).rejects.toBeInstanceOf(VersionConflictError);
    });

    it('borra el proyecto y registra historial DELETED', async () => {
      const existing = makeProject({ version: 3 });
      const deleted = makeProject({
        version: 4,
        deletedAt: new Date('2026-02-01T00:00:00.000Z'),
      });
      vi.mocked(findProjectById).mockResolvedValue(existing);
      vi.mocked(softDeleteWithOptimisticLock).mockResolvedValue(deleted);
      vi.mocked(createHistoryRepo).mockResolvedValue({} as never);

      const result = await softDeleteProject(VALID_UUID, 3, ACTOR);

      expect(result).toBe(deleted);
      expect(softDeleteWithOptimisticLock).toHaveBeenCalledWith(
        existing.id,
        3,
        TX,
      );

      const expectedHistory: NewHistoryEntry = {
        entityType: 'PROJECT',
        entityId: deleted.id,
        entityKey: deleted.keyPrefix,
        actorType: ACTOR.actorType,
        clientSource: ACTOR.clientSource,
        modelName: null,
        action: 'DELETED',
        summary: `Proyecto ${deleted.keyPrefix} (${deleted.name}) borrado`,
      };
      expect(createHistoryRepo).toHaveBeenCalledWith(expectedHistory, TX);
    });
  });

  describe('listProjects', () => {
    it('aplica el límite por defecto de 50', async () => {
      vi.mocked(findProjects).mockResolvedValue([]);

      await listProjects();

      expect(findProjects).toHaveBeenCalledWith({ limit: 50 });
    });

    it('clampea el límite entre 1 y 100 y conserva filtros', async () => {
      vi.mocked(findProjects).mockResolvedValue([]);

      await listProjects({ status: 'ACTIVE', limit: 0 });
      await listProjects({ status: 'ACTIVE', limit: 101 });

      expect(findProjects).toHaveBeenNthCalledWith(1, {
        status: 'ACTIVE',
        limit: 1,
      });
      expect(findProjects).toHaveBeenNthCalledWith(2, {
        status: 'ACTIVE',
        limit: 100,
      });
    });
  });
});
