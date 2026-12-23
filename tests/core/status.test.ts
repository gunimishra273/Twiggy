import { describe, it, expect, afterEach } from 'vitest';
import { statusAt, stageTimes, secondsPerMinute } from '../../src/core/status';

const placedAt = new Date('2026-12-23T10:00:00Z');
const order = { placedAt, prepMinutes: 10, travelMinutes: 27 };
const after = (seconds: number) => statusAt(order, new Date(placedAt.getTime() + seconds * 1000), 6);

afterEach(() => {
  delete process.env.SIM_SECONDS_PER_MINUTE;
});

describe('order simulator', () => {
  it.each([
    [0, 'PLACED'], [11, 'PLACED'], [12, 'ACCEPTED'], [47, 'ACCEPTED'], [48, 'PREPARING'],
    [60, 'OUT_FOR_DELIVERY'], [221, 'OUT_FOR_DELIVERY'], [222, 'DELIVERED'], [9999, 'DELIVERED'],
  ])('at %i seconds is %s', (seconds, status) => {
    expect(after(seconds)).toBe(status);
  });

  it('delivers exactly at the quoted ETA', () => {
    const delivered = stageTimes(order, 60).at(-1)!;
    expect(delivered.at.getTime() - placedAt.getTime()).toBe(37 * 60_000);
  });

  it('stays cancelled', () => {
    expect(statusAt({ ...order, cancelledAt: placedAt }, new Date('2027-01-01'), 6)).toBe('CANCELLED');
  });

  it('ignores a bad speed setting', () => {
    process.env.SIM_SECONDS_PER_MINUTE = 'fast';
    expect(secondsPerMinute()).toBe(10);
  });
});
