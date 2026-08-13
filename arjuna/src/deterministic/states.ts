// Instrument state machine (spec §6.1). Price ≠ thesis. Pure transition
// logic here; persistence + alerting live in the callers.
export type InstrumentState =
  | 'NORMAL'
  | 'PRICE_BREACH'
  | 'THESIS_AT_RISK'
  | 'THESIS_BROKEN'
  | 'UNRECONCILED';

export type Substate = 'MARKET_DRIVEN' | null;

export interface StateRecord {
  state: InstrumentState;
  substate: Substate;
}

export interface TransitionResult {
  next: StateRecord;
  changed: boolean;
  reason_code: string;
}

/** Auto transition: adjusted price fell below thesis_break_below. */
export function onPriceBelowThesisBreak(cur: StateRecord): TransitionResult {
  if (cur.state === 'THESIS_BROKEN' || cur.state === 'UNRECONCILED' || cur.state === 'PRICE_BREACH') {
    return { next: cur, changed: false, reason_code: 'NOOP_STATE' };
  }
  return {
    next: { state: 'PRICE_BREACH', substate: null },
    changed: true,
    reason_code: 'AUTO_PRICE_BREACH',
  };
}

/** Breach Investigation outcome (spec §6.1 a/b/c), computed deterministically. */
export interface BreachInvestigationInput {
  /** true if a corporate action fully explains the price move */
  corporateActionExplains: boolean;
  /** index change % over same window (e.g. ^NSEI day move) */
  indexChangePct: number | null;
  /** instrument change % over same window */
  instrumentChangePct: number;
  /** 14-day judgment sweep found a high-confidence 'challenges' or any 🔴 trigger */
  sweepFoundChallenge: boolean;
}

export function breachInvestigation(cur: StateRecord, inp: BreachInvestigationInput): TransitionResult {
  if (cur.state !== 'PRICE_BREACH') return { next: cur, changed: false, reason_code: 'NOT_IN_BREACH' };
  // (a) corporate action explains the fall → false breach, revert
  if (inp.corporateActionExplains) {
    return { next: { state: 'NORMAL', substate: null }, changed: true, reason_code: 'FALSE_BREACH_CA' };
  }
  // (c) sweep found thesis challenge → escalate
  if (inp.sweepFoundChallenge) {
    return { next: { state: 'THESIS_AT_RISK', substate: null }, changed: true, reason_code: 'SWEEP_CHALLENGE' };
  }
  // (b) market-wide: index down comparably (≥60% of instrument's fall) → tag substate
  if (
    inp.indexChangePct !== null &&
    inp.indexChangePct < 0 &&
    inp.instrumentChangePct < 0 &&
    Math.abs(inp.indexChangePct) >= 0.6 * Math.abs(inp.instrumentChangePct)
  ) {
    return {
      next: { state: 'PRICE_BREACH', substate: 'MARKET_DRIVEN' },
      changed: cur.substate !== 'MARKET_DRIVEN',
      reason_code: 'MARKET_DRIVEN',
    };
  }
  return { next: cur, changed: false, reason_code: 'BREACH_UNEXPLAINED' };
}

/** Auto escalation from judgment sweep (any state below AT_RISK). */
export function onThesisChallenge(cur: StateRecord): TransitionResult {
  if (cur.state === 'NORMAL' || cur.state === 'PRICE_BREACH') {
    return { next: { state: 'THESIS_AT_RISK', substate: null }, changed: true, reason_code: 'AUTO_AT_RISK' };
  }
  return { next: cur, changed: false, reason_code: 'NOOP_STATE' };
}

/** Human command /mark_broken, or human-confirmed 'breaks' judgment. */
export function onMarkBroken(cur: StateRecord): TransitionResult {
  if (cur.state === 'THESIS_BROKEN') return { next: cur, changed: false, reason_code: 'NOOP_STATE' };
  return { next: { state: 'THESIS_BROKEN', substate: null }, changed: true, reason_code: 'HUMAN_MARK_BROKEN' };
}

/** Human /confirm_review after memo version increments (spec §6.1). */
export function onConfirmReview(cur: StateRecord, memoVersionIncremented: boolean): TransitionResult {
  if (cur.state !== 'THESIS_BROKEN') return { next: cur, changed: false, reason_code: 'NOT_BROKEN' };
  if (!memoVersionIncremented) return { next: cur, changed: false, reason_code: 'MEMO_NOT_REVERSIONED' };
  return { next: { state: 'NORMAL', substate: null }, changed: true, reason_code: 'HUMAN_CONFIRM_REVIEW' };
}

/** Human /reset_breach — allowed only for MARKET_DRIVEN breaches with intact triggers. */
export function onResetBreach(cur: StateRecord, triggersIntact: boolean): TransitionResult {
  if (cur.state !== 'PRICE_BREACH' || cur.substate !== 'MARKET_DRIVEN') {
    return { next: cur, changed: false, reason_code: 'RESET_NOT_ALLOWED' };
  }
  if (!triggersIntact) return { next: cur, changed: false, reason_code: 'TRIGGERS_NOT_INTACT' };
  return { next: { state: 'NORMAL', substate: null }, changed: true, reason_code: 'HUMAN_RESET_BREACH' };
}

/** Buys are suspended in every state except NORMAL (spec §6.1, R01). */
export function buysSuspended(cur: StateRecord): boolean {
  return cur.state !== 'NORMAL';
}
