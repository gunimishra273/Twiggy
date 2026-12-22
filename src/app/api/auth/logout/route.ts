import { clearedSessionCookie } from '@/auth/session';
import { isJson, notJson } from '@/http/respond';

export async function POST(req: Request) {
  if (!isJson(req)) return notJson();
  return Response.json({ ok: true }, { headers: { 'set-cookie': clearedSessionCookie() } });
}
