import { getUsuals } from '@/core/history';
import { sessionUserId } from '@/auth/session';
import { errorResponse, unauthorized } from '@/http/respond';

export async function GET(req: Request) {
  const userId = await sessionUserId(req);
  if (!userId) return unauthorized();
  try {
    return Response.json({ usuals: await getUsuals(userId) });
  } catch (e) {
    return errorResponse(e);
  }
}
