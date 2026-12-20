import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { APP_VERSION } from '../version.js';
import { registerProjectsTools } from './tools/projects.tools.js';
import { registerTasksTools } from './tools/tasks.tools.js';
import { registerCommentsTools } from './tools/comments.tools.js';

export function createMcpServer(): McpServer {
  const server = new McpServer({
    name: 'devhub',
    version: APP_VERSION,
  });

  registerAllTools(server);

  return server;
}

function registerAllTools(server: McpServer): void {
  registerTasksTools(server);
  registerProjectsTools(server);
  registerCommentsTools(server);
}
