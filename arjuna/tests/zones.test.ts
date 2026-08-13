import { describe, it, expect } from 'vitest';
import { detectCrossings, nearestZone, zonesAt, type MemoZones } from '../src/deterministic/zones.js';

// M&M memo zones (memos/memo_MM.md)
const Z: MemoZones = { accumulate_below: 3150, strong_buy_below: 3000, trim_above: 5000, thesis_break_below: 2700 };

describe('zone crossings (PH1 acceptance: simulated zone crossing)', () => {
  it('detects crossing into accumulate on a fall through 3150', () => {
    const c = detectCrossings(3200, 3100, Z);
    expect(c).toEqual([{ zone: 'accumulate', direction: 'into', level: 3150 }]);
  });
  it('detects strong_buy and accumulate together on a big gap down', () => {
    const c = detectCrossings(3200, 2950, Z);
    const zones = c.map((x) => x.zone).sort();
    expect(zones).toEqual(['accumulate', 'strong_buy']);
    expect(c.every((x) => x.direction === 'into')).toBe(true);
  });
  it('detects thesis_break crossing below 2700', () => {
    const c = detectCrossings(2750, 2690, Z);
    expect(c).toContainEqual({ zone: 'thesis_break', direction: 'into', level: 2700 });
  });
  it('detects trim crossing above 5000', () => {
    const c = detectCrossings(4990, 5010, Z);
    expect(c).toEqual([{ zone: 'trim', direction: 'into', level: 5000 }]);
  });
  it('detects exit out of a zone on recovery', () => {
    const c = detectCrossings(3100, 3200, Z);
    expect(c).toEqual([{ zone: 'accumulate', direction: 'out_of', level: 3150 }]);
  });
  it('no crossings when price stays put', () => {
    expect(detectCrossings(3433, 3440, Z)).toEqual([]);
  });
});

describe('zone membership & distance', () => {
  it('CMP 3433 is in no zone, 9.0% above accumulate (memo v2.0 states 9.0%)', () => {
    expect(zonesAt(3433, Z)).toEqual([]);
    const nz = nearestZone(3433, Z);
    expect(nz.zone).toBe('accumulate');
    expect(nz.distPct).toBeCloseTo(8.98, 1);
  });
  it('2650 is inside thesis_break, strong_buy and accumulate', () => {
    expect(zonesAt(2650, Z)).toEqual(['thesis_break', 'strong_buy', 'accumulate']);
  });
});
