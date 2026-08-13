// Reconciliation (spec §6.3, I3/I4). No Kite read access exists in this
// build (broker adapter is PH8) — reconciliation runs against owner-typed
// holdings via /reconcile, matching the PH4 gate text verbatim:
// "reconciliation of ledger vs manual records clean." Pure diff; the
// system NEVER trades to fix a difference and NEVER silently edits the
// ledger — this module only classifies, callers act.
export interface HoldingLine {
  symbol: string;
  qty: number;
}

export interface Mismatch {
  symbol: string;
  derivedQty: number;
  actualQty: number;
  diff: number;
}

export interface ReconciliationResult {
  clean: boolean;
  mismatches: Mismatch[];
}

const QTY_EPSILON = 1e-6;

export function reconcile(derived: Map<string, number>, actual: HoldingLine[]): ReconciliationResult {
  const mismatches: Mismatch[] = [];
  const actualMap = new Map(actual.map((h) => [h.symbol, h.qty]));
  const symbols = new Set([...derived.keys(), ...actualMap.keys()]);
  for (const symbol of symbols) {
    const derivedQty = derived.get(symbol) ?? 0;
    const actualQty = actualMap.get(symbol) ?? 0;
    const diff = actualQty - derivedQty;
    if (Math.abs(diff) > QTY_EPSILON) {
      mismatches.push({ symbol, derivedQty, actualQty, diff });
    }
  }
  return { clean: mismatches.length === 0, mismatches };
}

/** ANY mismatch → instrument (or account) state UNRECONCILED → all live
 * execution locked instantly (I3/I4). This is a pure predicate; callers
 * apply the state transition and EXECUTION_LOCK. */
export function requiresLock(result: ReconciliationResult): boolean {
  return !result.clean;
}
