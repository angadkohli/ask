import { describe, it, expect } from 'vitest';
import {
  onPriceBelowThesisBreak,
  breachInvestigation,
  onThesisChallenge,
  onMarkBroken,
  onConfirmReview,
  onResetBreach,
  buysSuspended,
  type StateRecord,
} from '../src/deterministic/states.js';

const NORMAL: StateRecord = { state: 'NORMAL', substate: null };
const BREACH: StateRecord = { state: 'PRICE_BREACH', substate: null };

describe('state machine (spec 6.1; PH1 acceptance: seeded PRICE_BREACH runs Breach Investigation)', () => {
  it('NORMAL → PRICE_BREACH on price below thesis break', () => {
    const t = onPriceBelowThesisBreak(NORMAL);
    expect(t.changed).toBe(true);
    expect(t.next.state).toBe('PRICE_BREACH');
    expect(buysSuspended(t.next)).toBe(true);
  });
  it('breach investigation (a): corporate action explains → false breach, revert to NORMAL', () => {
    const t = breachInvestigation(BREACH, {
      corporateActionExplains: true,
      indexChangePct: -0.2,
      instrumentChangePct: -20,
      sweepFoundChallenge: false,
    });
    expect(t.next.state).toBe('NORMAL');
    expect(t.reason_code).toBe('FALSE_BREACH_CA');
  });
  it('breach investigation (b): market-wide fall → MARKET_DRIVEN substate, stays in breach', () => {
    const t = breachInvestigation(BREACH, {
      corporateActionExplains: false,
      indexChangePct: -3.4,
      instrumentChangePct: -4.0,
      sweepFoundChallenge: false,
    });
    expect(t.next.state).toBe('PRICE_BREACH');
    expect(t.next.substate).toBe('MARKET_DRIVEN');
  });
  it('breach investigation (c): sweep challenge → THESIS_AT_RISK', () => {
    const t = breachInvestigation(BREACH, {
      corporateActionExplains: false,
      indexChangePct: -0.1,
      instrumentChangePct: -5,
      sweepFoundChallenge: true,
    });
    expect(t.next.state).toBe('THESIS_AT_RISK');
  });
  it('unexplained idiosyncratic breach stays PRICE_BREACH with reason code', () => {
    const t = breachInvestigation(BREACH, {
      corporateActionExplains: false,
      indexChangePct: -0.1,
      instrumentChangePct: -6,
      sweepFoundChallenge: false,
    });
    expect(t.changed).toBe(false);
    expect(t.reason_code).toBe('BREACH_UNEXPLAINED');
  });
  it('THESIS_BROKEN only via human path; recovery needs memo re-version + confirm', () => {
    const broken = onMarkBroken({ state: 'THESIS_AT_RISK', substate: null });
    expect(broken.next.state).toBe('THESIS_BROKEN');
    // /confirm_review without memo version increment refuses
    const refuse = onConfirmReview(broken.next, false);
    expect(refuse.changed).toBe(false);
    expect(refuse.reason_code).toBe('MEMO_NOT_REVERSIONED');
    const ok = onConfirmReview(broken.next, true);
    expect(ok.next.state).toBe('NORMAL');
  });
  it('/reset_breach only for MARKET_DRIVEN with intact triggers', () => {
    const md: StateRecord = { state: 'PRICE_BREACH', substate: 'MARKET_DRIVEN' };
    expect(onResetBreach(md, true).next.state).toBe('NORMAL');
    expect(onResetBreach(md, false).changed).toBe(false);
    expect(onResetBreach(BREACH, true).changed).toBe(false); // not market-driven
  });
  it('judgment challenge escalates NORMAL/BREACH but never downgrades BROKEN', () => {
    expect(onThesisChallenge(NORMAL).next.state).toBe('THESIS_AT_RISK');
    expect(onThesisChallenge({ state: 'THESIS_BROKEN', substate: null }).changed).toBe(false);
  });
});
