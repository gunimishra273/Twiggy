import { getMenu, type MenuInput } from '@/core/menu';
import { sessionUserId } from '@/auth/session';
import { errorResponse, unauthorized } from '@/http/respond';
import { queryObject } from '@/http/query';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await sessionUserId(req);
  if (!userId) return unauthorized();
  try {
    const input = queryObject(req, ['maxPrice', 'minSpice', 'maxSpice'], ['vegOnly', 'includeUnsafe']) as MenuInput;
    return Response.json(await getMenu(userId, (await params).id, input));
  } catch (e) {
    return errorResponse(e);
  }
}
