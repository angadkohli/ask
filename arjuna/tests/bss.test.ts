import { describe, it, expect } from 'vitest';
import { brierScore, validScenarios, aggregateBss, bssGrade, calibrationLine } from '../src/deterministic/bss.js';

describe('Brier & BSS (spec 4.4)', () => {
  it('brier = Σ(p−o)²/2', () => {
    const s = [
      { label: 'up', p: 0.6 },
      { label: 'flat', p: 0.3 },
      { label: 'down', p: 0.1 },
    ];
    // outcome up: ((0.4)² + (0.3)² + (0.1)²)/2 = (0.16+0.09+0.01)/2 = 0.13
    expect(brierScore(s, 'up')).toBeCloseTo(0.13, 10);
    // perfect forecast → 0
    expect(brierScore([{ label: 'up', p: 1 }, { label: 'down', p: 0 }], 'up')).toBe(0);
    // maximally wrong → 1
    expect(brierScore([{ label: 'up', p: 1 }, { label: 'down', p: 0 }], 'down')).toBe(1);
  });
  it('scenario validation: probs sum to 1.0', () => {
    expect(validScenarios([{ label: 'a', p: 0.5 }, { label: 'b', p: 0.5 }])).toBe(true);
    expect(validScenarios([{ label: 'a', p: 0.5 }, { label: 'b', p: 0.6 }])).toBe(false);
    expect(validScenarios([{ label: 'a', p: 1.0 }])).toBe(false);
  });
  it('BSS = 1 − brier/reference; grades per spec', () => {
    const resolved = Array.from({ length: 30 }, () => ({ brier: 0.2, reference_brier: 0.25 }));
    const bss = aggregateBss(resolved)!;
    expect(bss).toBeCloseTo(0.2, 10);
    expect(bssGrade(bss, 30)).toBe('strong');
    expect(bssGrade(0.1, 30)).toBe('good');
    expect(bssGrade(0.02, 30)).toBe('marginal');
    expect(bssGrade(-0.1, 30)).toBe('no-skill');
  });
  it('minimum n=30 before any grade (spec: below prints insufficient sample)', () => {
    const resolved = Array.from({ length: 29 }, () => ({ brier: 0.1, reference_brier: 0.3 }));
    expect(bssGrade(aggregateBss(resolved), 29)).toBe('insufficient sample (n=29)');
    expect(calibrationLine(resolved)).toBe('Calibration: insufficient sample (n=29)');
  });
});
