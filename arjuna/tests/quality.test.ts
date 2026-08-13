import { describe, it, expect } from 'vitest';
import { quoteQuality, fiiQuality, checkQuoteSanity } from '../src/deterministic/quality.js';
import { checkSufficiency } from '../src/deterministic/sufficiency.js';

describe('data quality & staleness (spec 3.9)', () => {
  const now = new Date('2026-08-13T10:00:00Z');
  it('quote stale after 20m in-session, fine off-session', () => {
    const old = new Date(now.getTime() - 25 * 60_000);
    expect(quoteQuality(old, now, true)).toBe('stale');
    expect(quoteQuality(old, now, false)).toBe('ok');
    expect(quoteQuality(new Date(now.getTime() - 10 * 60_000), now, true)).toBe('ok');
  });
  it('FII stale after 26h', () => {
    expect(fiiQuality(new Date(now.getTime() - 27 * 3_600_000), now)).toBe('stale');
    expect(fiiQuality(new Date(now.getTime() - 20 * 3_600_000), now)).toBe('ok');
  });
});

describe('corrupted data detection (spec 6.4 MALFUNCTION class)', () => {
  it('negative price is corrupted', () => {
    expect(checkQuoteSanity(-5, 100, false).corrupted).toBe(true);
  });
  it('>20% tick without corporate action is corrupted; with CA it is not', () => {
    expect(checkQuoteSanity(70, 100, false)).toEqual({ corrupted: true, reason: 'GT20PCT_TICK_NO_CA' });
    expect(checkQuoteSanity(70, 100, true).corrupted).toBe(false);
    expect(checkQuoteSanity(85, 100, false).corrupted).toBe(false);
  });
});

describe('sufficiency gate (spec 3.9, I9)', () => {
  it('blocks on unjudged filings or stale CA state with reason codes', () => {
    expect(checkSufficiency({ unjudgedFilings24h: 2, unappliedCorporateActions: 0, quoteQuality: 'ok' })).toEqual({
      sufficient: false,
      reason_codes: ['FILINGS_UNJUDGED'],
    });
    expect(checkSufficiency({ unjudgedFilings24h: 0, unappliedCorporateActions: 1, quoteQuality: 'stale' }).reason_codes).toEqual([
      'CA_NOT_CURRENT',
      'QUOTE_STALE',
    ]);
    expect(checkSufficiency({ unjudgedFilings24h: 0, unappliedCorporateActions: 0, quoteQuality: 'ok' }).sufficient).toBe(true);
  });
});
