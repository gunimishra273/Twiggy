import { isOpenAt } from './hours';

/** `is_open=false` always closes a restaurant. ENFORCE_HOURS=true also applies its opening hours (IST). */
export function isTakingOrders(r: { isOpen: boolean; openHours: string }, now: Date = new Date()): boolean {
  if (!r.isOpen) return false;
  return process.env.ENFORCE_HOURS === 'true' ? isOpenAt(r.openHours, now) : true;
}
