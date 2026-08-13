import { describe, it, expect } from 'vitest';
import { inMarketSession, istHHMM } from '../src/util/time.js';
import { parseNavAll, computeDrift } from '../src/ingest/amfi.js';
import { loadEnv, assertNoLiveAuto } from '../src/env.js';
import { makeSessionCookie, verifySessionCookie } from '../src/dashboard/auth.js';

describe('IST session guard (spec 3.1: 09:15-15:30)', () => {
  it('inside session on a weekday', () => {
    // 2026-08-13 is a Thursday. 10:00 IST = 04:30 UTC
    expect(inMarketSession(new Date('2026-08-13T04:30:00Z'))).toBe(true);
    expect(istHHMM(new Date('2026-08-13T04:30:00Z'))).toBe('10:00');
  });
  it('outside session before 09:15, after 15:30, and on weekends', () => {
    expect(inMarketSession(new Date('2026-08-13T03:30:00Z'))).toBe(false); // 09:00 IST
    expect(inMarketSession(new Date('2026-08-13T10:30:00Z'))).toBe(false); // 16:00 IST
    expect(inMarketSession(new Date('2026-08-16T04:30:00Z'))).toBe(false); // Sunday
  });
});

describe('AMFI parse + 80/20 drift (spec 3.7)', () => {
  const sample = [
    'Scheme Code;ISIN Div Payout;ISIN Growth;Scheme Name;Net Asset Value;Date',
    '120716;INF789F01XA0;INF789F01XB8;UTI Nifty;180.5;13-Aug-2026',
    '119523;INF109K01VQ1;-;ICICI Corp Bond;30.1;13-Aug-2026',
  ].join('\n');
  it('parses only configured codes', () => {
    const navs = parseNavAll(sample, new Set(['120716', '119523']));
    expect(navs.get('120716')).toBeCloseTo(180.5);
    expect(navs.get('119523')).toBeCloseTo(30.1);
  });
  it('computes drift and band', () => {
    const navs = new Map([
      ['E1', 90],
      ['D1', 10],
    ]);
    const r = computeDrift(
      navs,
      [
        { code: 'E1', label: 'eq', bucket: 'equity' },
        { code: 'D1', label: 'db', bucket: 'debt' },
      ],
      80
    )!;
    expect(r.equityPct).toBeCloseTo(90);
    expect(r.outOfBand).toBe(true); // +10 > ±5
  });
});

describe('I8: LIVE_AUTO impossible in this build', () => {
  it('empty intent passes; any value throws', () => {
    expect(() => assertNoLiveAuto(loadEnv({ LIVE_AUTO_SIGNED_INTENT: '' } as never))).not.toThrow();
    expect(() => assertNoLiveAuto(loadEnv({ LIVE_AUTO_SIGNED_INTENT: 'signed' } as never))).toThrow(/LIVE_AUTO/);
  });
});

describe('dashboard session cookies (spec 15.1)', () => {
  it('round-trips and expires', () => {
    const c = makeSessionCookie(Date.now());
    expect(verifySessionCookie(c)).toBe(true);
    expect(verifySessionCookie('12345.forged')).toBe(false);
    const expired = makeSessionCookie(Date.now() - 13 * 3_600_000);
    expect(verifySessionCookie(expired)).toBe(false);
  });
});
