// Position derivation (spec §2.7): "Positions are DERIVED: fold(confirmed
// transactions, corporate_actions). Never declared, never edited directly."
// Pure fold — no DB, no I/O. Callers pass confirmed transactions ordered by
// trade_date and applicable corporate actions; this module has no opinion
// on where they came from.
import { applyToPosition, type CorporateAction } from './corporateActions.js';

export interface Txn {
  symbol: string;
  side: 'BUY' | 'SELL';
  qty: number;
  price: number;
  trade_date: string; // YYYY-MM-DD
  brokerage: number;
  stt: number;
  exch_charges: number;
  gst: number;
  stamp: number;
  sebi_fee: number;
  dp_charge: number;
  slippage: number;
}

export interface Position {
  symbol: string;
  qty: number;
  avgCost: number; // per-share, cost-basis inclusive of buy-side charges
  realizedPnl: number;
  /** lots still held, oldest first, for FIFO tax-lot STCG/LTCG classification */
  lots: Array<{ qty: number; cost: number; trade_date: string }>;
}

function emptyPosition(symbol: string): Position {
  return { symbol, qty: 0, avgCost: 0, realizedPnl: 0, lots: [] };
}

/** Total charges on one transaction (buy-side charges are added to cost
 * basis; sell-side charges reduce proceeds — spec §8.3/§8.4 intent). */
function totalCharges(t: Txn): number {
  return t.brokerage + t.stt + t.exch_charges + t.gst + t.stamp + t.sebi_fee + t.dp_charge + t.slippage;
}

/** Apply one confirmed transaction to a position (FIFO for sells). */
function applyTxn(pos: Position, t: Txn): Position {
  const charges = totalCharges(t);
  if (t.side === 'BUY') {
    const costPerShare = t.price + charges / t.qty;
    const newQty = pos.qty + t.qty;
    const newAvgCost = newQty > 0 ? (pos.qty * pos.avgCost + t.qty * costPerShare) / newQty : 0;
    return {
      ...pos,
      qty: newQty,
      avgCost: newAvgCost,
      lots: [...pos.lots, { qty: t.qty, cost: costPerShare, trade_date: t.trade_date }],
    };
  }
  // SELL: consume lots FIFO, realize P&L net of sell-side charges
  let remaining = t.qty;
  let realized = pos.realizedPnl;
  const netProceedsPerShare = t.price - charges / t.qty;
  const lots = [...pos.lots];
  while (remaining > 1e-9 && lots.length > 0) {
    const lot = lots[0];
    const take = Math.min(lot.qty, remaining);
    realized += take * (netProceedsPerShare - lot.cost);
    lot.qty -= take;
    remaining -= take;
    if (lot.qty <= 1e-9) lots.shift();
  }
  const newQty = pos.qty - t.qty;
  return { ...pos, qty: newQty, realizedPnl: realized, lots };
}

/** Fold all confirmed transactions and applicable corporate actions into
 * current positions, keyed by symbol. Transactions must be pre-sorted by
 * trade_date ascending; corporate actions are applied at their ex_date
 * point in the sequence. */
export function derivePositions(
  transactions: Txn[],
  corporateActions: Array<CorporateAction & { symbol: string }>
): Map<string, Position> {
  const positions = new Map<string, Position>();
  const sorted = [...transactions].sort((a, b) => a.trade_date.localeCompare(b.trade_date));
  const caBySymbol = new Map<string, Array<CorporateAction & { symbol: string }>>();
  for (const ca of corporateActions) {
    const list = caBySymbol.get(ca.symbol) ?? [];
    list.push(ca);
    caBySymbol.set(ca.symbol, list);
  }
  for (const list of caBySymbol.values()) list.sort((a, b) => a.ex_date.localeCompare(b.ex_date));

  let caCursor = new Map<string, number>();
  for (const t of sorted) {
    // apply any corporate actions for this symbol whose ex_date <= this txn's date
    const cas = caBySymbol.get(t.symbol) ?? [];
    let idx = caCursor.get(t.symbol) ?? 0;
    let pos = positions.get(t.symbol) ?? emptyPosition(t.symbol);
    while (idx < cas.length && cas[idx].ex_date <= t.trade_date) {
      if (pos.qty > 0) {
        const transformed = applyToPosition({ qty: pos.qty, avgCost: pos.avgCost }, cas[idx]);
        pos = {
          ...pos,
          qty: transformed.qty,
          avgCost: transformed.avgCost,
          lots: pos.lots.map((l) => {
            const t2 = applyToPosition({ qty: l.qty, avgCost: l.cost }, cas[idx]);
            return { ...l, qty: t2.qty, cost: t2.avgCost };
          }),
        };
      }
      idx++;
    }
    caCursor.set(t.symbol, idx);
    pos = applyTxn(pos, t);
    positions.set(t.symbol, pos);
  }

  // Final catch-up: apply any corporate actions that occurred after the
  // last transaction on a symbol. Callers are expected to pass only CAs
  // that have already occurred as of the query date (spec: applied=true or
  // ex_date <= "as of"); this fold has no notion of "now" itself, so a CA
  // dated after the last trade would otherwise never reach the standing
  // position — which is the bug the bonus-invariant test catches.
  for (const [symbol, cas] of caBySymbol) {
    let idx = caCursor.get(symbol) ?? 0;
    let pos = positions.get(symbol);
    if (!pos) continue;
    while (idx < cas.length) {
      if (pos.qty > 0) {
        const transformed = applyToPosition({ qty: pos.qty, avgCost: pos.avgCost }, cas[idx]);
        pos = {
          ...pos,
          qty: transformed.qty,
          avgCost: transformed.avgCost,
          lots: pos.lots.map((l) => {
            const t2 = applyToPosition({ qty: l.qty, avgCost: l.cost }, cas[idx]);
            return { ...l, qty: t2.qty, cost: t2.avgCost };
          }),
        };
      }
      idx++;
    }
    positions.set(symbol, pos);
  }
  return positions;
}

export function marketValue(pos: Position, price: number): number {
  return pos.qty * price;
}

export function unrealizedPnl(pos: Position, price: number): number {
  return pos.qty * (price - pos.avgCost);
}
