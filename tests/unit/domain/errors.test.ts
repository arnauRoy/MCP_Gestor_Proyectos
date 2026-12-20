import { describe, expect, it } from 'vitest';

import {
  DomainError,
  NotFoundError,
  ValidationError,
  VersionConflictError,
} from '../../../src/domain/errors.js';

/**
 * Tests de los errores de dominio: código, `name` e identidad de clase.
 * `runTool` depende de `instanceof DomainError` y del `code` para construir
 * `[CODE] mensaje`, así que estos detalles son contrato público.
 */
describe('domain/errors', () => {
  it('NotFoundError expone código NOT_FOUND y su propio nombre', () => {
    const error = new NotFoundError('Proyecto no encontrado');

    expect(error.code).toBe('NOT_FOUND');
    expect(error.name).toBe('NotFoundError');
    expect(error.message).toBe('Proyecto no encontrado');
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error).toBeInstanceOf(DomainError);
    expect(error).toBeInstanceOf(Error);
  });

  it('VersionConflictError expone código VERSION_CONFLICT y su nombre', () => {
    const error = new VersionConflictError('Versión desactualizada');

    expect(error.code).toBe('VERSION_CONFLICT');
    expect(error.name).toBe('VersionConflictError');
    expect(error).toBeInstanceOf(VersionConflictError);
    expect(error).toBeInstanceOf(DomainError);
  });

  it('ValidationError expone código VALIDATION_ERROR y su nombre', () => {
    const error = new ValidationError('Entrada inválida');

    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.name).toBe('ValidationError');
    expect(error).toBeInstanceOf(ValidationError);
    expect(error).toBeInstanceOf(DomainError);
  });

  it('mantiene instanceof tras capturar como Error', () => {
    try {
      throw new NotFoundError('No existe');
    } catch (error) {
      expect(error).toBeInstanceOf(NotFoundError);
      expect(error).toBeInstanceOf(DomainError);
    }
  });
});
