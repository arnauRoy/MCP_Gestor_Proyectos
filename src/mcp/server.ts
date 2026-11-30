import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerTasksTools } from './tools/tasks.tools.js';

export function createMcpServer():McpServer{
    const server= new McpServer({
        name:"Gestor-proyectos",
        version: "1.0.0.0",
    });

    registerAllTools(server);

    return server;
} 

function registerAllTools(server:McpServer):void{
    registerTasksTools(server);
}