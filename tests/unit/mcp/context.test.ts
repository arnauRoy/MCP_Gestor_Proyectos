import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getActorContext } from '../../../src/mcp/context.js';

/**
 * Tests de `getActorContext`: lee variables de entorno inyectadas por el
 * cliente MCP y normaliza el resultado para la auditoría.
 */

const ORIGINAL_CLIENT = process.env.MCP_CLIENT_NAME;
const ORIGINAL_MODEL = process.env.MCP_MODEL_NAME;

function restoreEnv(): void {
  if (ORIGINAL_CLIENT === undefined) {
    delete process.env.MCP_CLIENT_NAME;
  } else {
    process.env.MCP_CLIENT_NAME = ORIGINAL_CLIENT;
  }

  if (ORIGINAL_MODEL === undefined) {
    delete process.env.MCP_MODEL_NAME;
  } else {
    process.env.MCP_MODEL_NAME = ORIGINAL_MODEL;
  }
}

beforeEach(() => {
  delete process.env.MCP_CLIENT_NAME;
  delete process.env.MCP_MODEL_NAME;
});

afterEach(() => {
  restoreEnv();
});

describe('mcp/context', () => {
  it('usa unknown-client y modelName null si faltan las variables', () => {
    const actor = getActorContext();

    expect(actor).toEqual({
      actorType: 'AI_AGENT',
      clientSource: 'unknown-client',
      modelName: null,
    });
  });

  it('lee MCP_CLIENT_NAME y MCP_MODEL_NAME y recorta espacios', () => {
    process.env.MCP_CLIENT_NAME = '  claude-desktop  ';
    process.env.MCP_MODEL_NAME = '  claude-sonnet-4  ';

    const actor = getActorContext();

    expect(actor).toEqual({
      actorType: 'AI_AGENT',
      clientSource: 'claude-desktop',
      modelName: 'claude-sonnet-4',
    });
  });

  it('deja modelName null si solo hay cliente', () => {
    process.env.MCP_CLIENT_NAME = 'cursor';

    expect(getActorContext()).toEqual({
      actorType: 'AI_AGENT',
      clientSource: 'cursor',
      modelName: null,
    });
  });

  it('recorta los valores a la longitud de las columnas de auditoría', () => {
    process.env.MCP_CLIENT_NAME = 'c'.repeat(60);
    process.env.MCP_MODEL_NAME = 'm'.repeat(120);

    const actor = getActorContext();

    expect(actor.clientSource).toHaveLength(50);
    expect(actor.modelName).toHaveLength(100);
  });
});
