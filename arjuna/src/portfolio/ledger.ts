// Portfolio ledger service (spec §2.7, §6.3): DB wiring around the pure
// positions.ts fold. Positions are DERIVED — this module never writes a
// "position" row, only reads transactions/corporate_actions and folds.
import { query } from '../db.js';
import { derivePositions, type Txn, type Position } from '../deterministic/positions.js';
import type { CorporateAction, CaType } from '../deterministic/corporateActions.js';
import { computeCosts } from '../deterministic/costModel.js';

const DEFAULT_ACCOUNT_ID = 'primary';

export async function ensureDefaultAccount(): Promise<void> {
  await query(
    `INSERT INTO accounts(id, broker, label) VALUES($1,'manual','Primary (manual entry, PH4-7)')
     ON CONFLICT(id) DO NOTHING`,
    [DEFAULT_ACCOUNT_ID]
  );
}

interface TxnRow extends Txn {
  account_id: string;
  txn_id: number;
}

async function confirmedTransactions(accountId = DEFAULT_ACCOUNT_ID): Promise<TxnRow[]> {
  const r = await query<{
    txn_id: number;
    account_id: string;
    symbol: string;
    side: 'BUY' | 'SELL';
    qty: string;
    price: string;
    trade_date: string;
    brokerage: string | null;
    stt: string | null;
    exch_charges: string | null;
    gst: string | null;
    stamp: string | null;
    sebi_fee: string | null;
    dp_charge: string | null;
    slippage: string | null;
  }>(
    `SELECT txn_id, account_id, symbol, side, qty, price, trade_date::text,
            brokerage, stt, exch_charges, gst, stamp, sebi_fee, dp_charge, slippage
     FROM transactions WHERE account_id=$1 AND status='confirmed' ORDER BY trade_date, txn_id`,
    [accountId]
  );
  return r.rows.map((t) => ({
    txn_id: t.txn_id,
    account_id: t.account_id,
    symbol: t.symbol,
    side: t.side,
    qty: Number(t.qty),
    price: Number(t.price),
    trade_date: t.trade_date,
    brokerage: Number(t.brokerage ?? 0),
    stt: Number(t.stt ?? 0),
    exch_charges: Number(t.exch_charges ?? 0),
    gst: Number(t.gst ?? 0),
    stamp: Number(t.stamp ?? 0),
    sebi_fee: Number(t.sebi_fee ?? 0),
    dp_charge: Number(t.dp_charge ?? 0),
    slippage: Number(t.slippage ?? 0),
  }));
}

async function appliedCorporateActions(): Promise<Array<CorporateAction & { symbol: string }>> {
  const r = await query<{ symbol: string; ca_type: CaType; ratio: string | null; ex_date: string }>(
    `SELECT symbol, ca_type, ratio, ex_date::text FROM corporate_actions
     WHERE applied=true AND ca_type <> 'pending_review'`
  );
  return r.rows.map((row) => ({ ...row, details: {} }));
}

/** Current derived positions for an account — the ONLY way position state
 * is ever read (spec §2.7: "never declared, never edited directly"). */
export async function currentPositions(accountId = DEFAULT_ACCOUNT_ID): Promise<Map<string, Position>> {
  const [txns, cas] = await Promise.all([confirmedTransactions(accountId), appliedCorporateActions()]);
  return derivePositions(txns, cas);
}

export interface PendingTxnInput {
  accountId?: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  qty: number;
  price: number;
  strategyId: string | null;
  forecastId: number | null;
  memoVersion: string | null;
  mode: 'PAPER' | 'LIVE_SIGNAL';
  tradeDate?: string;
}

/** ACTED notes create status='pending' transactions; only confirmation via
 * /reconcile promotes them (spec §6.3). Cost/tax fields are computed at
 * pending-creation time using the deterministic cost model so the pending
 * row is already fully costed. */
export async function createPendingTransaction(inp: PendingTxnInput): Promise<number> {
  const costs = computeCosts({ side: inp.side, price: inp.price, qty: inp.qty });
  const tradeDate = inp.tradeDate ?? new Date().toISOString().slice(0, 10);
  const r = await query<{ txn_id: number }>(
    `INSERT INTO transactions(account_id, symbol, side, qty, price, trade_date, broker,
       brokerage, stt, exch_charges, gst, stamp, sebi_fee, dp_charge, slippage,
       strategy_id, forecast_id, memo_version, mode, status)
     VALUES($1,$2,$3,$4,$5,$6,'manual',$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,'pending')
     RETURNING txn_id`,
    [
      inp.accountId ?? DEFAULT_ACCOUNT_ID,
      inp.symbol,
      inp.side,
      inp.qty,
      inp.price,
      tradeDate,
      costs.brokerage,
      costs.stt,
      costs.exch_charges,
      costs.gst,
      costs.stamp,
      costs.sebi_fee,
      costs.dp_charge,
      costs.slippage,
      inp.strategyId,
      inp.forecastId,
      inp.memoVersion,
      inp.mode,
    ]
  );
  return r.rows[0].txn_id;
}

/** Confirmation/reconciliation promotes a pending transaction (spec §6.3). */
export async function confirmTransaction(txnId: number): Promise<void> {
  await query(`UPDATE transactions SET status='confirmed' WHERE txn_id=$1`, [txnId]);
}

export async function pendingTransactions(accountId = DEFAULT_ACCOUNT_ID): Promise<
  Array<{ txn_id: number; symbol: string; side: string; qty: number; price: number; created_at: Date }>
> {
  const r = await query<{ txn_id: number; symbol: string; side: string; qty: string; price: string; created_at: Date }>(
    `SELECT txn_id, symbol, side, qty, price, created_at FROM transactions
     WHERE account_id=$1 AND status='pending' ORDER BY created_at`,
    [accountId]
  );
  return r.rows.map((r) => ({ ...r, qty: Number(r.qty), price: Number(r.price) }));
}

export { DEFAULT_ACCOUNT_ID };
