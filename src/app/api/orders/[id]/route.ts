import { cancelOrder, trackOrder } from '@/core/orders';
import { sessionUserId } from '@/auth/session';
import { errorResponse, isJson, notJson, unauthorized } from '@/http/respond';

type Context = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Context) {
  const userId = await sessionUserId(req);
  if (!userId) return unauthorized();
  try {
    return Response.json(await trackOrder(userId, (await params).id));
  } catch (e) {
    return errorResponse(e);
  }
}

/** Cancels. The order is kept, with status CANCELLED. */
export async function DELETE(req: Request, { params }: Context) {
  const userId = await sessionUserId(req);
  if (!userId) return unauthorized();
  if (!isJson(req)) return notJson();
  try {
    return Response.json(await cancelOrder(userId, (await params).id));
  } catch (e) {
    return errorResponse(e);
  }
}
