// SUFFICIENCY gate (spec §3.9, I9). Pre-action check: before any TRADE-book
// entry the symbol's last-24h filings queue must be fully judged AND the
// corporate-action state current; otherwise INSUFFICIENT → block.
// In PH1-PH3 (OBSERVE) there are no trade entries; the gate still runs so
// its verdict can be shown on alerts and verified before PH4.
export interface SufficiencyInput {
  unjudgedFilings24h: number;
  unappliedCorporateActions: number;
  quoteQuality: 'ok' | 'stale' | 'conflicting' | 'missing';
}

export interface SufficiencyVerdict {
  sufficient: boolean;
  reason_codes: string[];
}

export function checkSufficiency(inp: SufficiencyInput): SufficiencyVerdict {
  const reasons: string[] = [];
  if (inp.unjudgedFilings24h > 0) reasons.push('FILINGS_UNJUDGED');
  if (inp.unappliedCorporateActions > 0) reasons.push('CA_NOT_CURRENT');
  if (inp.quoteQuality !== 'ok') reasons.push(`QUOTE_${inp.quoteQuality.toUpperCase()}`);
  return { sufficient: reasons.length === 0, reason_codes: reasons };
}
