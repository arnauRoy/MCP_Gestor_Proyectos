import {
  createProjectSchema,
  deleteProjectSchema,
  getProjectSchema,
  listProjectsSchema,
  updateProjectSchema,
} from '../../../../src/mcp/schemas/project.schema.js';

const VALID_UUID = '11111111-1111-4111-8111-111111111111';

import { describe, expect, it } from 'vitest';

describe('project.schema', () => {
    describe('createProjectSchema', () => {
      it('acepta datos válidos mínimos y opcionales', () => {
        expect(
          createProjectSchema.safeParse({
            keyPrefix: 'MCP',
            name: 'Project Management MCP',
            description: 'Servidor centralizado',
          }).success,
        ).toBe(true);
      });

      it('rechaza campos desconocidos por z.strictObject', () => {
        expect(
          createProjectSchema.safeParse({
            keyPrefix: 'MCP',
            name: 'Test',
            key_prefix: 'OTRO',
          }).success,
        ).toBe(false);
      });

      it('rechaza keyPrefix de más de 8 caracteres o vacío', () => {
        expect(
          createProjectSchema.safeParse({ keyPrefix: '', name: 'Test' }).success,
        ).toBe(false);
        expect(
          createProjectSchema.safeParse({ keyPrefix: 'ABCDEFGHI', name: 'Test' })
            .success,
        ).toBe(false);
      });
    });

    describe('getProjectSchema', () => {
      it('acepta solo id o solo keyPrefix', () => {
        expect(getProjectSchema.safeParse({ id: VALID_UUID }).success).toBe(true);
        expect(getProjectSchema.safeParse({ keyPrefix: 'MCP' }).success).toBe(true);
      });

      it('rechaza ambos o ninguno', () => {
        expect(
          getProjectSchema.safeParse({ id: VALID_UUID, keyPrefix: 'MCP' }).success,
        ).toBe(false);
        expect(getProjectSchema.safeParse({}).success).toBe(false);
      });
    });

    describe('listProjectsSchema', () => {
      it('acepta objeto vacío y filtros válidos', () => {
        expect(listProjectsSchema.safeParse({}).success).toBe(true);
        expect(
          listProjectsSchema.safeParse({
            status: 'ACTIVE',
            limit: 20,
          }).success,
        ).toBe(true);
      });

      it('rechaza limit fuera de rango (1..100) o status inválido', () => {
        expect(listProjectsSchema.safeParse({ limit: 0 }).success).toBe(false);
        expect(listProjectsSchema.safeParse({ limit: 101 }).success).toBe(false);
        expect(listProjectsSchema.safeParse({ status: 'INVALID' }).success).toBe(
          false,
        );
      });
    });

    describe('updateProjectSchema', () => {
      it('acepta actualización válida con null para limpiar descripción', () => {
        expect(
          updateProjectSchema.safeParse({
            keyPrefix: 'MCP',
            expectedVersion: 1,
            name: 'Nuevo nombre',
            description: null,
          }).success,
        ).toBe(true);
      });

      it('exige expectedVersion entero positivo y exactamente id o keyPrefix', () => {
        expect(
          updateProjectSchema.safeParse({
            id: VALID_UUID,
            keyPrefix: 'MCP',
            expectedVersion: 1,
          }).success,
        ).toBe(false);
        expect(
          updateProjectSchema.safeParse({
            keyPrefix: 'MCP',
            expectedVersion: 0,
          }).success,
        ).toBe(false);
      });
    });

    describe('deleteProjectSchema', () => {
      it('acepta id o keyPrefix con expectedVersion', () => {
        expect(
          deleteProjectSchema.safeParse({
            keyPrefix: 'MCP',
            expectedVersion: 2,
          }).success,
        ).toBe(true);
      });

      it('falla si falta expectedVersion o hay ambigüedad de identificador', () => {
        expect(
          deleteProjectSchema.safeParse({ keyPrefix: 'MCP' }).success,
        ).toBe(false);
        expect(
          deleteProjectSchema.safeParse({
            id: VALID_UUID,
            keyPrefix: 'MCP',
            expectedVersion: 1,
          }).success,
        ).toBe(false);
      });
    });
  });