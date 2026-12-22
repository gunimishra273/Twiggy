const IST_OFFSET_MINUTES = 5 * 60 + 30;
const RANGE = /^([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Is a restaurant with hours such as "10:00-23:00" or "18:00-02:00" open at this instant?
 * Hours are Indian Standard Time. Opening minute is inside the range, closing minute is not.
 * Unreadable hours count as closed.
 */
export function isOpenAt(openHours: string, nowUtc: Date): boolean {
  const match = RANGE.exec(openHours);
  if (!match) return false;

  const [, openH, openM, closeH, closeM] = match.map(Number);
  const open = openH * 60 + openM;
  const close = closeH * 60 + closeM;
  const now = (nowUtc.getUTCHours() * 60 + nowUtc.getUTCMinutes() + IST_OFFSET_MINUTES) % (24 * 60);

  // A range whose end is not after its start runs past midnight.
  return open < close ? now >= open && now < close : now >= open || now < close;
}
