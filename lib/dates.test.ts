import { describe, expect, it } from 'vitest';
import { localDate, localDateTime } from './dates';

// The test time zone is set in vitest.config.ts.
describe('local dates', () => {
  it('uses the reader’s day and names the offset', () => {
    expect(localDate('2026-01-02T23:30:00.000Z')).toBe('2026-01-03');
    expect(localDateTime('2026-01-02T23:30:00.000Z')).toBe('2026-01-03 07:30 (UTC+8)');
  });
  it('leaves something readable when the date is not valid', () => {
    expect(localDate('unknown')).toBe('unknown');
    expect(localDateTime('unknown')).toBe('unknown');
  });
});
