import { createMcpHandler } from '@modelcontextprotocol/server';
import { resolveToken } from '@/auth/tokens';
import { fail } from '@/http/respond';
import { createMcpServer } from '@/mcp/server';

export const maxDuration = 30;

/** Remote MCP endpoint (Streamable HTTP, stateless). Every request must carry a user's bearer token. */
async function handle(req: Request): Promise<Response> {
  const token = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '')?.[1];
  const user = token ? await resolveToken(token) : null;
  if (!user) {
    return fail(401, 'UNAUTHORIZED', 'Send Authorization: Bearer <token>. Get one from POST /api/eval/token', {
      'www-authenticate': 'Bearer',
    });
  }
  return createMcpHandler(() => createMcpServer(user)).fetch(req);
}

export { handle as GET, handle as POST, handle as DELETE };
