import { trackOrder, type OrderView } from '@/core/orders';
import { isFinal } from '@/core/status';
import { sessionUserId } from '@/auth/session';
import { errorResponse, unauthorized } from '@/http/respond';

export const maxDuration = 60;
const CLOSE_AFTER_MS = 55_000; // the browser reconnects by itself
const POLL_MS = 1_000;

/** Server-sent events: one message each time the status changes. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await sessionUserId(req);
  if (!userId) return unauthorized();
  // 204 tells EventSource to stop reconnecting once the final status was received.
  const last = req.headers.get('last-event-id');
  if (last === 'DELIVERED' || last === 'CANCELLED') return new Response(null, { status: 204 });

  const { id } = await params;
  let order: OrderView;
  try {
    order = await trackOrder(userId, id);
  } catch (e) {
    return errorResponse(e);
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const startedAt = Date.now();
      let sent = '';
      try {
        while (!req.signal.aborted) {
          if (order.status !== sent) {
            sent = order.status;
            controller.enqueue(encoder.encode(`id: ${sent}\nretry: 2000\ndata: ${JSON.stringify(order)}\n\n`));
          }
          if (isFinal(order.status) || Date.now() - startedAt > CLOSE_AFTER_MS) break;
          await new Promise((resolve) => setTimeout(resolve, POLL_MS));
          order = await trackOrder(userId, id);
        }
        controller.close();
      } catch {
        controller.error(new Error('stream stopped'));
      }
    },
  });

  return new Response(stream, {
    headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform' },
  });
}
