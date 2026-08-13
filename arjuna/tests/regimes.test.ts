import { describe, it, expect } from 'vitest';
import { computeRegimes, distributionShiftNotes } from '../src/deterministic/regimes.js';

describe('regime computation on seeded history (PH2 acceptance)', () => {
  it('oil_shock: Brent 5-session > +5%', () => {
    expect(computeRegimes({ brent: [80, 81, 82, 83, 84, 85] })).toContain('oil_shock'); // +6.25%
    expect(computeRegimes({ brent: [80, 80.5, 81, 81.5, 82, 83] })).not.toContain('oil_shock'); // +3.75%
  });
  it('yen_carry_stress: USDJPY 5-session < −2%', () => {
    expect(computeRegimes({ usdjpy: [150, 149, 148, 147, 146.5, 146] })).toContain('yen_carry_stress'); // −2.67%
    expect(computeRegimes({ usdjpy: [150, 150, 150, 149, 149, 148] })).not.toContain('yen_carry_stress'); // −1.33%
  });
  it('fii_risk_off: 5-day net < −₹15,000 Cr', () => {
    expect(computeRegimes({ fiiNet5d: [-4000, -3500, -2000, -3000, -3600] })).toContain('fii_risk_off'); // −16,100
    expect(computeRegimes({ fiiNet5d: [-4000, -3500, -2000, -3000, -2000] })).not.toContain('fii_risk_off'); // −14,500
  });
  it('us_yield_pressure: ^TNX 5-session > +25bp', () => {
    expect(computeRegimes({ tnx: [4.0, 4.05, 4.1, 4.15, 4.2, 4.3] })).toContain('us_yield_pressure'); // +30bp
    expect(computeRegimes({ tnx: [4.0, 4.0, 4.1, 4.1, 4.2, 4.2] })).not.toContain('us_yield_pressure'); // +20bp
  });
  it('calendar flags map through; missing series produce no tags (never fabricate)', () => {
    expect(computeRegimes({ fomcWeek: true, bojWeek: true, budgetWindow: true })).toEqual([
      'fomc_week',
      'boj_week',
      'budget_window',
    ]);
    expect(computeRegimes({})).toEqual([]);
    expect(computeRegimes({ brent: [80, 90] })).toEqual([]); // insufficient window
  });
  it('documented distribution shifts', () => {
    expect(distributionShiftNotes(['fii_risk_off'])).toEqual(['fii_risk_off active: widen downside tail']);
    expect(distributionShiftNotes(['fomc_week'])[0]).toMatch(/widen both tails/);
  });
});
