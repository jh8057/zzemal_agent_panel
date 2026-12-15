// Tiny stdio MCP server for tests: `echo` returns its text, `secret` reports whether PANEL_TEST_VAR reached it.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const server = new McpServer({ name: 'echo', version: '0.0.0' });
server.registerTool('echo', { inputSchema: { text: z.string() } }, async ({ text }) => ({
  content: [{ type: 'text', text: `echo: ${text}` }],
}));
server.registerTool('env', {}, async () => ({
  content: [{ type: 'text', text: `var=${process.env.PANEL_TEST_VAR ?? 'none'} other=${process.env.PANEL_OTHER_VAR ?? 'none'}` }],
}));
await server.connect(new StdioServerTransport());
