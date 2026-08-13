import { describe, it, expect } from 'vitest';
import {
  priceAdjustmentFactor,
  applyToSeries,
  applyToPosition,
  adjustedPrice,
  caExplainsMove,
  type CorporateAction,
  type QuotePoint,
} from '../src/deterministic/corporateActions.js';
import { detectCrossings, type MemoZones } from '../src/deterministic/zones.js';
import { onPriceBelowThesisBreak, breachInvestigation } from '../src/deterministic/states.js';

const BONUS_1_4: CorporateAction = { symbol: 'M&M', ca_type: 'bonus', ratio: '1:4', ex_date: '2026-09-01' };

describe('CI INVARIANT TEST (spec 6.2): seeded 1:4 bonus ⇒ zero P&L change, zero state change', () => {
  it('position value is exactly conserved through the bonus', () => {
    const pos = { qty: 100, avgCost: 3200 };
    const after = applyToPosition(pos, BONUS_1_4);
    // 1:4 bonus → 125 shares, avg cost 2560
    expect(after.qty).toBeCloseTo(125, 10);
    expect(after.avgCost).toBeCloseTo(2560, 10);
    expect(after.qty * after.avgCost).toBeCloseTo(pos.qty * pos.avgCost, 8); // zero P&L change
    // market value at theoretical ex price is also conserved
    const preMv = pos.qty * 3400;
    const postMv = after.qty * 3400 * priceAdjustmentFactor(BONUS_1_4);
    expect(postMv).toBeCloseTo(preMv, 8);
  });

  it('adjusted series shows no artificial drop across ex-date (a split is never a 50% loss)', () => {
    const series: QuotePoint[] = [
      { date: '2026-08-28', price: 3400, adj_factor: 1 },
      { date: '2026-08-29', price: 3410, adj_factor: 1 },
      { date: '2026-09-01', price: 2728, adj_factor: 1 }, // raw price drops 20% on ex-date
    ];
    const adj = applyToSeries(series, BONUS_1_4);
    const prices = adj.map(adjustedPrice);
    // pre-ex points scaled by 4/5 = 0.8 → 2720, 2728; ex-day raw 2728
    expect(prices[0]).toBeCloseTo(2720, 6);
    expect(prices[1]).toBeCloseTo(2728, 6);
    const dayMove = Math.abs((prices[2] - prices[1]) / prices[1]) * 100;
    expect(dayMove).toBeLessThan(1); // no artificial cliff
  });

  it('zero state change: adjusted prices never cross thesis_break, and the CA path reverts a raw-price breach', () => {
    const Z: MemoZones = { accumulate_below: 3150, strong_buy_below: 3000, trim_above: 5000, thesis_break_below: 2700 };
    // RAW prices would look like a breach (3410 → 2728 is close to 2700):
    const rawCrossings = detectCrossings(3410, 2728, Z);
    expect(rawCrossings.length).toBeGreaterThan(0); // raw view would panic (accumulate+strong_buy)
    // ADJUSTED view (both sides on the same basis): 2728 vs adjusted-prev 2728 → nothing
    const f = priceAdjustmentFactor(BONUS_1_4);
    const adjCrossings = detectCrossings(3410 * f, 2728, Z);
    expect(adjCrossings).toEqual([]);
    // And even if a raw breach fired first, Breach Investigation step (a) reverts it:
    expect(caExplainsMove(3410, 2728, BONUS_1_4)).toBe(true);
    const breached = onPriceBelowThesisBreak({ state: 'NORMAL', substate: null });
    const t = breachInvestigation(breached.next, {
      corporateActionExplains: caExplainsMove(3410, 2728, BONUS_1_4),
      indexChangePct: 0,
      instrumentChangePct: -20,
      sweepFoundChallenge: false,
    });
    expect(t.next.state).toBe('NORMAL'); // zero net state change
    expect(t.reason_code).toBe('FALSE_BREACH_CA');
  });
});

describe('adjustment factors', () => {
  it('bonus 1:4 → 0.8; split 10:2 → 0.2; dividend → 1', () => {
    expect(priceAdjustmentFactor(BONUS_1_4)).toBeCloseTo(0.8, 10);
    expect(priceAdjustmentFactor({ symbol: 'X', ca_type: 'split', ratio: '10:2', ex_date: '2026-01-01' })).toBeCloseTo(0.2, 10);
    expect(priceAdjustmentFactor({ symbol: 'X', ca_type: 'dividend', ratio: null, ex_date: '2026-01-01' })).toBe(1);
  });
});
