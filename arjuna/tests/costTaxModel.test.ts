import { describe, it, expect } from 'vitest';
import { computeCosts, costFraction, roundTripCostFraction, COST_RATES } from '../src/deterministic/costModel.js';
import { taxProvisionForLot, postTaxReturn, STCG_RATE_PCT, LTCG_RATE_PCT } from '../src/deterministic/taxModel.js';

describe('cost model (spec §8.3, live from PAPER onward)', () => {
  it('buy costs: zero brokerage, STT+exchange+GST+stamp+SEBI, no DP charge', () => {
    const c = computeCosts({ side: 'BUY', price: 100, qty: 100 }); // turnover 10,000
    expect(c.brokerage).toBe(0);
    expect(c.stt).toBeCloseTo(10_000 * 0.001, 6); // 0.1%
    expect(c.exch_charges).toBeCloseTo(10_000 * 0.0000297, 6);
    expect(c.stamp).toBeCloseTo(10_000 * 0.00015, 6); // 0.015% buy only
    expect(c.dp_charge).toBe(0); // buy side has no DP charge
    expect(c.gst).toBeCloseTo((c.brokerage + c.exch_charges) * 0.18, 6);
  });

  it('sell costs: DP charge applies, no stamp duty', () => {
    const c = computeCosts({ side: 'SELL', price: 100, qty: 100 });
    expect(c.stamp).toBe(0);
    expect(c.dp_charge).toBeCloseTo(13.5 * 1.18, 6);
  });

  it('slippage = half-spread + fixed 10bp of turnover', () => {
    const c = computeCosts({ side: 'BUY', price: 100, qty: 100, halfSpreadBp: 5 });
    expect(c.slippage).toBeCloseTo(10_000 * (15 / 10_000), 6);
  });

  it('cost fraction and round-trip fraction are small but nonzero', () => {
    const f = costFraction({ side: 'BUY', price: 3400, qty: 30 });
    expect(f).toBeGreaterThan(0);
    expect(f).toBeLessThan(0.01); // well under 1% for a delivery trade
    const rt = roundTripCostFraction(3400, 30);
    expect(rt).toBeGreaterThan(f); // round trip costs more than one leg
  });

  it('rates match the spec verbatim', () => {
    expect(COST_RATES.sttPct).toBe(0.1);
    expect(COST_RATES.gstPct).toBe(18);
    expect(COST_RATES.sebiFeePerCrore).toBe(10);
  });
});

describe('tax model (spec §8.4: net expectancy is post-tax)', () => {
  it('TRADE book always STCG regardless of holding period', () => {
    const r = taxProvisionForLot({
      book: 'TRADE',
      sellDate: '2028-01-01',
      sellPricePerShare: 200,
      lots: [],
      lot: { qty: 10, costPerShare: 100, buyDate: '2020-01-01' }, // 8 years held
    });
    expect(r.ratePct).toBe(STCG_RATE_PCT);
    expect(r.provision).toBeCloseTo(10 * 100 * 0.2, 6);
  });

  it('INVEST book: <12m is STCG, >=12m is LTCG', () => {
    const short = taxProvisionForLot({
      book: 'INVEST',
      sellDate: '2026-06-01',
      sellPricePerShare: 150,
      lots: [],
      lot: { qty: 10, costPerShare: 100, buyDate: '2026-01-01' }, // 5 months
    });
    expect(short.isLongTerm).toBe(false);
    expect(short.ratePct).toBe(STCG_RATE_PCT);

    const long = taxProvisionForLot({
      book: 'INVEST',
      sellDate: '2027-06-01',
      sellPricePerShare: 150,
      lots: [],
      lot: { qty: 10, costPerShare: 100, buyDate: '2026-01-01' }, // 17 months
    });
    expect(long.isLongTerm).toBe(true);
    expect(long.ratePct).toBe(LTCG_RATE_PCT);
    expect(long.provision).toBeCloseTo(10 * 50 * 0.125, 6);
  });

  it('losses provision zero (no negative tax)', () => {
    const r = taxProvisionForLot({
      book: 'INVEST',
      sellDate: '2027-06-01',
      sellPricePerShare: 80,
      lots: [],
      lot: { qty: 10, costPerShare: 100, buyDate: '2026-01-01' },
    });
    expect(r.gain).toBeLessThan(0);
    expect(r.provision).toBe(0);
  });

  it('post-tax return is conservative vs pre-tax benchmark (spec: "conservative by construction")', () => {
    expect(postTaxReturn(0.20, 12.5)).toBeCloseTo(0.175, 6);
    expect(postTaxReturn(-0.05, 12.5)).toBe(-0.05); // losses untaxed
  });
});
