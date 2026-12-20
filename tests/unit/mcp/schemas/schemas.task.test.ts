import { describe, expect, it } from 'vitest';

import {
  createTaskSchema,
  deleteTaskSchema,
  getTaskSchema,
  listTasksSchema,
  updateTaskSchema,
} from '../../../../src/mcp/schemas/task.schema.js';

const VALID_UUID = '11111111-1111-4111-8111-111111111111';

describe('task.schema', () => {
  describe('createTaskSchema', () => {
    it('acepta creación mínima con projectId válido y title', () => {
      expect(
        createTaskSchema.safeParse({
          projectId: VALID_UUID,
          title: 'Implementar auditoría',
        }).success,
      ).toBe(true);

      expect(
        createTaskSchema.safeParse({
          projectKey: 'MCP',
          title: 'Implementar auditoría',
        }).success,
      ).toBe(true);      
    });

   it('rechaza enviar projectId y projectKey a la vez o title vacío', () => {
      expect(
        createTaskSchema.safeParse({
          projectId: VALID_UUID,
          projectKey: 'MCP',
          title: 'Ambiguo',
        }).success,
      ).toBe(false);

      expect(
        createTaskSchema.safeParse({
          projectKey: 'MCP',
          title: '   ',
        }).success,
      ).toBe(false);
    });

    it('valida formato ISO en dueDate', () => {
      expect(
        createTaskSchema.safeParse({
          projectKey: 'MCP',
          title: 'Con fecha',
          dueDate: '2026-12-31T23:59:59Z',
        }).success,
      ).toBe(true);

      expect(
        createTaskSchema.safeParse({
          projectKey: 'MCP',
          title: 'Fecha inválida',
          dueDate: 'mañana',
        }).success,
      ).toBe(false);
    });
    
  });

  describe('getTaskSchema', () => {
    it('acepta solo id o solo shortKey', () => {
      expect(getTaskSchema.safeParse({ id: VALID_UUID }).success).toBe(true);
      expect(getTaskSchema.safeParse({ shortKey: 'MCP-1' }).success).toBe(true);
    });

    it('rechaza ambos o ninguno', () => {
      expect(
        getTaskSchema.safeParse({ id: VALID_UUID, shortKey: 'MCP-1' }).success,
      ).toBe(false);
      expect(getTaskSchema.safeParse({}).success).toBe(false);
    });
  });

  describe('listTasksSchema', () => {
    it('acepta filtros por separado (projectId o projectKey)', () => {
      expect(
        listTasksSchema.safeParse({
          projectId: VALID_UUID,
          status: 'TODO',
          priority: 'HIGH',
        }).success,
      ).toBe(true);
      expect(
        listTasksSchema.safeParse({
          projectKey: 'MCP',
          assignedTo: 'claude-desktop',
          limit: 50,
        }).success,
      ).toBe(true);
    });

    it('prohíbe enviar projectId y projectKey a la vez', () => {
      expect(
        listTasksSchema.safeParse({
          projectId: VALID_UUID,
          projectKey: 'MCP',
        }).success,
      ).toBe(false);
    });
  });

  describe('updateTaskSchema', () => {
    it('permite null para limpiar campos opcionales y actualiza estado', () => {
      expect(
        updateTaskSchema.safeParse({
          shortKey: 'MCP-1',
          expectedVersion: 2,
          status: 'IN_PROGRESS',
          description: null,
          handoffNote: null,
          assignedTo: null,
          dueDate: null,
        }).success,
      ).toBe(true);
    });

    it('rechaza actualización sin identificador único o con versión inválida', () => {
      expect(
        updateTaskSchema.safeParse({
          id: VALID_UUID,
          shortKey: 'MCP-1',
          expectedVersion: 1,
        }).success,
      ).toBe(false);
      expect(
        updateTaskSchema.safeParse({
          shortKey: 'MCP-1',
          expectedVersion: -1,
        }).success,
      ).toBe(false);
    });
  });

  describe('deleteTaskSchema', () => {
    it('acepta id o shortKey con expectedVersion', () => {
      expect(
        deleteTaskSchema.safeParse({
          shortKey: 'MCP-1',
          expectedVersion: 3,
        }).success,
      ).toBe(true);
    });

    it('rechaza campos extra o falta de versión', () => {
      expect(
        deleteTaskSchema.safeParse({
          shortKey: 'MCP-1',
          expectedVersion: 3,
          force: true,
        }).success,
      ).toBe(false);
      expect(
        deleteTaskSchema.safeParse({ shortKey: 'MCP-1' }).success,
      ).toBe(false);
    });
  });
});
