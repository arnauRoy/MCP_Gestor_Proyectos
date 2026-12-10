import { vi } from 'vitest';

import { db } from '../../../../src/infrastructure/database/connection.js';

/** Contexto de actor constante usado en los tests de servicios. */
export const ACTOR = {
  actorType: 'AI_AGENT',
  clientSource: 'test-client',
  modelName: null,
} as const;

/** UUID válido de ejemplo reutilizado en los tests de servicios. */
export const VALID_UUID = '11111111-1111-4111-8111-111111111111';

/** Ejecutor de transacción falso compartido. */
export const TX = {};

/** Referencia tipada al mock de `db.transaction`. */
export const transactionMock =
  db.transaction as unknown as ReturnType<typeof vi.fn>;

/**
 * Configura `db.transaction` para que ejecute el callback con un `tx` vacío.
 * Se llama en el `beforeEach` de cada archivo de test de servicios.
 */
export function mockTransaction(): void {
  transactionMock.mockImplementation(
    async (callback: (tx: unknown) => Promise<unknown>) => callback(TX),
  );
}

/**
 * Limpia todos los mocks y configura la transacción falsa. Equivale a hacer:
 * `vi.resetAllMocks(); mockTransaction();` en cada `beforeEach`.
 */
export function setupServiceMocks(): void {
  vi.resetAllMocks();
  mockTransaction();
}
