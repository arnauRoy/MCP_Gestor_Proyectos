import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

/** Firma de los handlers de herramienta MCP registrados en el servidor falso. */
export type ToolHandler = (input: unknown) => Promise<CallToolResult>;

/**
 * Construye un `McpServer` falso que captura los handlers registrados por
 * `registerXxxTools`. Útil para probar qué función llama cada tool y con qué
 * argumentos, sin necesidad de un servidor MCP real.
 */
export function createFakeServer(): {
  server: McpServer;
  tools: Map<string, ToolHandler>;
} {
  const tools = new Map<string, ToolHandler>();

  const fakeServer = {
    registerTool: (
      name: string,
      _config: unknown,
      handler: ToolHandler,
    ) => {
      tools.set(name, handler);
    },
  } as unknown as McpServer;

  return { server: fakeServer, tools };
}

/**
 * Extrae el texto plano del resultado de una tool MCP. Lanza si la respuesta
 * no contiene un bloque de texto (defensivo, igual que haríamos en producción).
 */
export function getText(result: CallToolResult): string {
  const block = result.content[0];

  if (block === undefined || block.type !== 'text') {
    throw new Error('La respuesta de la tool no contiene un bloque de texto');
  }

  return block.text;
}

/** Contexto de actor constante usado en los tests de herramientas MCP. */
export const ACTOR = {
  actorType: 'AI_AGENT',
  clientSource: 'test-client',
  modelName: null,
} as const;

/** UUID válido de ejemplo reutilizado en los tests de herramientas. */
export const VALID_UUID = '11111111-1111-4111-8111-111111111111';
