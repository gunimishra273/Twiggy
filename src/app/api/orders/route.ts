import { z } from 'zod';
import { listOrders, placeOrder } from '@/core/orders';
import { parse } from '@/core/profile';
import { sessionUserId } from '@/auth/session';
import { errorResponse, isJson, notJson, readJson, unauthorized } from '@/http/respond';

const body = z.object({ confirmationId: z.string().max(64), highValueAck: z.boolean().optional() });

export async function GET(req: Request) {
  const userId = await sessionUserId(req);
  if (!userId) return unauthorized();
  try {
    return Response.json({ orders: await listOrders(userId) });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  const userId = await sessionUserId(req);
  if (!userId) return unauthorized();
  if (!isJson(req)) return notJson();
  try {
    const { confirmationId, highValueAck } = parse(body, await readJson(req));
    return Response.json(await placeOrder(userId, confirmationId, { highValueAck }), { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
