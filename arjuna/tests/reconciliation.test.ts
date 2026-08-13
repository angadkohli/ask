import { describe, it, expect } from 'vitest';
import { reconcile, requiresLock } from '../src/deterministic/reconciliation.js';

describe('reconciliation (spec §6.3, I3/I4)', () => {
  it('clean when derived matches actual exactly', () => {
    const derived = new Map([['M&M', 100], ['TCS', 50]]);
    const r = reconcile(derived, [{ symbol: 'M&M', qty: 100 }, { symbol: 'TCS', qty: 50 }]);
    expect(r.clean).toBe(true);
    expect(requiresLock(r)).toBe(false);
  });

  it('ANY mismatch → not clean → lock required', () => {
    const derived = new Map([['M&M', 100]]);
    const r = reconcile(derived, [{ symbol: 'M&M', qty: 90 }]);
    expect(r.clean).toBe(false);
    expect(r.mismatches).toEqual([{ symbol: 'M&M', derivedQty: 100, actualQty: 90, diff: -10 }]);
    expect(requiresLock(r)).toBe(true);
  });

  it('a symbol present in actual but not derived (undeclared manual trade) is a mismatch', () => {
    const r = reconcile(new Map(), [{ symbol: 'RELIANCE', qty: 20 }]);
    expect(r.clean).toBe(false);
    expect(r.mismatches[0]).toEqual({ symbol: 'RELIANCE', derivedQty: 0, actualQty: 20, diff: 20 });
  });

  it('floating point noise below epsilon does not trip a mismatch', () => {
    const derived = new Map([['M&M', 100.0000001]]);
    const r = reconcile(derived, [{ symbol: 'M&M', qty: 100 }]);
    expect(r.clean).toBe(true);
  });
});
