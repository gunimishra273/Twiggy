import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { isOpenAt } from '../../src/core/hours';

/** Build the UTC instant for a given IST wall-clock time. */
const ist = (time: string) => new Date(`2026-12-22T${time}:00+05:30`);

describe('isOpenAt', () => {
  it('handles a range that crosses midnight', () => {
    expect(isOpenAt('18:00-02:00', ist('20:30'))).toBe(true);
    expect(isOpenAt('18:00-02:00', ist('01:00'))).toBe(true);
    expect(isOpenAt('18:00-02:00', ist('03:00'))).toBe(false);
    expect(isOpenAt('18:00-02:00', ist('12:00'))).toBe(false);
  });

  it('handles a same-day range', () => {
    expect(isOpenAt('10:00-23:00', ist('13:00'))).toBe(true);
    expect(isOpenAt('10:00-23:00', ist('23:30'))).toBe(false);
  });

  it('includes the opening minute and excludes the closing minute', () => {
    expect(isOpenAt('10:00-23:00', ist('10:00'))).toBe(true);
    expect(isOpenAt('10:00-23:00', ist('09:59'))).toBe(false);
    expect(isOpenAt('10:00-23:00', ist('23:00'))).toBe(false);
    expect(isOpenAt('18:00-02:00', ist('02:00'))).toBe(false);
  });

  it('treats unreadable hours as closed', () => {
    expect(isOpenAt('', ist('13:00'))).toBe(false);
    expect(isOpenAt('always', ist('13:00'))).toBe(false);
    expect(isOpenAt('25:00-26:00', ist('13:00'))).toBe(false);
  });

  it('can read every restaurant in the dataset', () => {
    const rows: { open_hours: string }[] = JSON.parse(readFileSync('data/restaurants.json', 'utf8'));
    // 20:00 IST is inside both formats used by the dataset
    expect(rows.every((r) => isOpenAt(r.open_hours, ist('20:00')))).toBe(true);
  });
});
