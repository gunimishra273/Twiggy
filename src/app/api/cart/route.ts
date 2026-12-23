import { z } from 'zod';
import { addToCart, clearCart, updateCartItem, viewCart } from '@/core/cart';
import { parse } from '@/core/profile';
import { sessionUserId } from '@/auth/session';
import { errorResponse, isJson, notJson, readJson, unauthorized } from '@/http/respond';

const line = z.object({ dishId: z.string().max(10), qty: z.number().int().optional() });

async function handle(req: Request, write: boolean, action: (userId: string) => Promise<unknown>) {
  const userId = await sessionUserId(req);
  if (!userId) return unauthorized();
  if (write && !isJson(req)) return notJson();
  try {
    return Response.json(await action(userId));
  } catch (e) {
    return errorResponse(e);
  }
}

export const GET = (req: Request) => handle(req, false, (userId) => viewCart(userId));

export const POST = (req: Request) =>
  handle(req, true, async (userId) => {
    const { dishId, qty } = parse(line, await readJson(req));
    return addToCart(userId, dishId, qty ?? 1);
  });

export const PATCH = (req: Request) =>
  handle(req, true, async (userId) => {
    const { dishId, qty } = parse(line.required(), await readJson(req));
    return updateCartItem(userId, dishId, qty);
  });

export const DELETE = (req: Request) => handle(req, true, (userId) => clearCart(userId));
