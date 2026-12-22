import { z } from 'zod';
import { parse } from '@/core/profile';
import { sessionUserId } from '@/auth/session';
import { issueToken, listTokens, revokeToken } from '@/auth/tokens';
import { errorResponse, fail, isJson, notJson, readJson, unauthorized } from '@/http/respond';

export async function GET(req: Request) {
  const userId = await sessionUserId(req);
  if (!userId) return unauthorized();
  try {
    return Response.json({ tokens: await listTokens(userId) });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  const userId = await sessionUserId(req);
  if (!userId) return unauthorized();
  if (!isJson(req)) return notJson();
  try {
    const { label } = parse(z.object({ label: z.string().trim().max(60).default('MCP client') }), await readJson(req));
    return Response.json(await issueToken(userId, label), { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function DELETE(req: Request) {
  const userId = await sessionUserId(req);
  if (!userId) return unauthorized();
  if (!isJson(req)) return notJson();
  try {
    const { id } = parse(z.object({ id: z.uuid() }), await readJson(req));
    if (!(await revokeToken(userId, id))) return fail(404, 'NOT_FOUND', 'Token not found');
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
