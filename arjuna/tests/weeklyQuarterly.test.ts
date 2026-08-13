import { describe, it, expect } from 'vitest';
import { isFirstSundayOfQuarter } from '../src/reports/weekly.js';

describe('quarterly synthesis trigger (spec §7.3: quarterly additions)', () => {
  it('true only on a Sunday in the first 7 days of Jan/Apr/Jul/Oct', () => {
    expect(isFirstSundayOfQuarter(new Date('2026-01-04T12:00:00Z'))).toBe(true); // Sunday
    expect(isFirstSundayOfQuarter(new Date('2026-04-05T12:00:00Z'))).toBe(true);
    expect(isFirstSundayOfQuarter(new Date('2026-01-11T12:00:00Z'))).toBe(false); // second Sunday
    expect(isFirstSundayOfQuarter(new Date('2026-02-01T12:00:00Z'))).toBe(false); // wrong month
  });
});
