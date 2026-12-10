import { describe, expect, it } from 'vitest';
import { cronDue, isValidCron } from './cronDue.js';

const at = (h: number, m: number, s = 0): Date => new Date(2026, 11, 10, h, m, s);
const MIN = 60_000;

describe('cronDue', () => {
  it('returns the last slot not older than the window', () => {
    expect(cronDue('0 3 * * *', at(3, 1), null, 4 * MIN)?.getTime()).toBe(at(3, 0).getTime());
  });

  it('returns null when the slot already fired', () => {
    expect(cronDue('0 3 * * *', at(3, 1), at(3, 0).toISOString(), 4 * MIN)).toBeNull();
  });

  it('does not catch up a missed slot', () => {
    expect(cronDue('0 3 * * *', at(3, 5), null, 4 * MIN)).toBeNull();
  });

  it('fires once for two ticks in the same minute', () => {
    const first = cronDue('*/1 * * * *', at(3, 1, 10), null, 4 * MIN);
    expect(first?.getTime()).toBe(at(3, 1).getTime());
    expect(cronDue('*/1 * * * *', at(3, 1, 40), first!.toISOString(), 4 * MIN)).toBeNull();
  });

  it('counts a slot equal to now', () => {
    expect(cronDue('0 3 * * *', at(3, 0), null, 4 * MIN)?.getTime()).toBe(at(3, 0).getTime());
  });

  it('throws on an invalid expression', () => {
    expect(() => cronDue('x', at(3, 1), null, 4 * MIN)).toThrow();
    expect(isValidCron('x')).toBe(false);
    expect(isValidCron('0 3 * * *')).toBe(true);
  });
});
