export const STAGES = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;
export type OrderStatus = (typeof STAGES)[number] | 'CANCELLED';

export interface Timed {
  placedAt: Date;
  prepMinutes: number;
  travelMinutes: number;
  cancelledAt?: Date | null;
}

/** Real seconds per simulated minute. */
export function secondsPerMinute(): number {
  const value = Number(process.env.SIM_SECONDS_PER_MINUTE);
  return value > 0 ? value : 10;
}

/**
 * When each stage begins, in simulated minutes after placing. Food leaves when it is cooked
 * (shortest prep is 10), and arrives exactly at the quoted ETA (prep + travel).
 */
function offsets(o: Timed) {
  return [0, 2, 8, o.prepMinutes, o.prepMinutes + o.travelMinutes];
}

export function stageTimes(o: Timed, secPerMin: number): { status: (typeof STAGES)[number]; at: Date }[] {
  return offsets(o).map((minutes, i) => ({
    status: STAGES[i],
    at: new Date(o.placedAt.getTime() + minutes * secPerMin * 1000),
  }));
}

/** The status is derived from the clock, so no background worker is needed. */
export function statusAt(o: Timed, now: Date, secPerMin: number): OrderStatus {
  if (o.cancelledAt) return 'CANCELLED';
  const reached = stageTimes(o, secPerMin).filter((s) => s.at <= now);
  return reached.at(-1)?.status ?? 'PLACED';
}

export const isFinal = (s: OrderStatus) => s === 'DELIVERED' || s === 'CANCELLED';
export const isCancellable = (s: OrderStatus) => s === 'PLACED' || s === 'ACCEPTED';
