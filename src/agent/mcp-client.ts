import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { createMcpServer } from '@/mcp/server';

export type ToolOutput = Record<string, unknown> & { error?: { code?: string; message: string; hint?: string } };

/** Genie uses the same MCP server as outside agents, over the same protocol, without a network hop. */
export async function connectTools(userId: string) {
  const handler = createMcpHandler(() => createMcpServer({ userId }));
  const client = new Client({ name: 'genie', version: '1.0.0' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL('http://genie.internal/mcp'), {
      fetch: async (url, init) => handler.fetch(new Request(url, init)),
    }),
  );
  const { tools } = await client.listTools();

  async function call(name: string, args: Record<string, unknown> = {}): Promise<ToolOutput> {
    const started = Date.now();
    const result = await client.callTool({ name, arguments: args });
    if (process.env.GENIE_DEBUG) console.log(`tool ${name}: ${Date.now() - started} ms`);
    if (!result.isError) return result.structuredContent as ToolOutput;
    const text = result.content[0]?.type === 'text' ? result.content[0].text : 'Tool failed';
    try {
      return JSON.parse(text) as ToolOutput;
    } catch {
      return { error: { message: text } };
    }
  }

  return { tools, call, close: () => client.close() };
}
