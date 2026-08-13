// Reconciliation service (spec §6.3, I3/I4). No broker read access exists
// (PH8); the owner types in what their broker/demat shows and this diffs it
// against derived positions. ANY mismatch → UNRECONCILED + EXECUTION_LOCK.
// The system NEVER trades to fix a difference and NEVER silently edits the
// ledger — mismatches are resolved only via explicit /reconcile correcting
// entries from the human.
import { query, setFlag, getFlag } from '../db.js';
import { currentPositions, DEFAULT_ACCOUNT_ID } from './ledger.js';
import { reconcile, requiresLock, type HoldingLine, type ReconciliationResult } from '../deterministic/reconciliation.js';

export async function runReconciliation(actual: HoldingLine[], accountId = DEFAULT_ACCOUNT_ID): Promise<ReconciliationResult> {
  const positions = await currentPositions(accountId);
  const derived = new Map<string, number>();
  for (const [symbol, pos] of positions) derived.set(symbol, pos.qty);
  const result = reconcile(derived, actual);
  if (requiresLock(result)) {
    await setFlag('execution_lock', 'true', `reconciliation mismatch: ${result.mismatches.map((m) => m.symbol).join(',')}`);
  } else {
    await setFlag('execution_lock', 'false', 'reconciliation clean');
  }
  await query(
    `INSERT INTO journal(kind, content) VALUES('reconciliation', $1)`,
    [
      result.clean
        ? `Reconciliation clean: ${derived.size} symbols matched.`
        : `Reconciliation MISMATCH: ${JSON.stringify(result.mismatches)}`,
    ]
  );
  return result;
}

export async function isExecutionLocked(): Promise<boolean> {
  return (await getFlag('execution_lock')) === 'true';
}

/** Explicit human correcting entry (spec §6.3): the system never edits the
 * ledger on its own, so a resolved mismatch is recorded as a manual
 * confirmed transaction that brings derived qty in line with actual qty,
 * with an explicit reason. Caller supplies the price to use for the
 * correcting entry (e.g. today's close) since correcting entries still
 * need a cost basis. */
export async function correctingEntry(
  symbol: string,
  qtyDelta: number,
  price: number,
  reason: string,
  accountId = DEFAULT_ACCOUNT_ID
): Promise<void> {
  if (qtyDelta === 0) return;
  const side = qtyDelta > 0 ? 'BUY' : 'SELL';
  await query(
    `INSERT INTO transactions(account_id, symbol, side, qty, price, trade_date, broker, status,
       brokerage, stt, exch_charges, gst, stamp, sebi_fee, dp_charge, slippage)
     VALUES($1,$2,$3,$4,$5, now()::date, 'manual-correction', 'confirmed', 0,0,0,0,0,0,0,0)`,
    [accountId, symbol, side, Math.abs(qtyDelta), price]
  );
  await query(`INSERT INTO journal(kind, memo_symbol, content) VALUES('reconcile_correction',$1,$2)`, [
    symbol,
    `Correcting entry: ${side} ${Math.abs(qtyDelta)} ${symbol} @ ${price} — ${reason}`,
  ]);
}
