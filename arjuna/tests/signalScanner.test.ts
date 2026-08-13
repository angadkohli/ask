import { describe, it, expect } from 'vitest';
import { modeAllowed } from '../src/intelligence/signalScanner.js';

describe('mode ceiling (spec §8.1: modes per-strategy; §5.1 TRADE stays PAPER until promoted)', () => {
  it('a strategy earning PH7 (LIVE_SIGNAL) is still capped by a lower configured max_mode', () => {
    expect(modeAllowed('PH7', 'LIVE_SIGNAL')).toBe(true);
    expect(modeAllowed('PH7', 'PAPER')).toBe(false); // e.g. TRADE strategies default here
    expect(modeAllowed('PH6', 'PAPER')).toBe(true);
    expect(modeAllowed('PH6', 'OBSERVE')).toBe(false);
  });

  it('unknown phase defaults to the safest (OBSERVE) mode', () => {
    expect(modeAllowed('PH4', 'OBSERVE')).toBe(true);
    expect(modeAllowed('PH4', 'PAPER')).toBe(true); // OBSERVE <= PAPER, still allowed, just never invoked at PH4
  });
});
