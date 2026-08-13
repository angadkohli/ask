// Indian delivery/swing cost model (spec §8.3). Live from PAPER onward — "a
// gate computed on fake costs is a fake gate." Pure math; constants are the
// spec's own documented values.
export const COST_RATES = {
  brokerageDelivery: 0, // Zerodha: ₹0 delivery
  sttPct: 0.1, // 0.1% buy+sell (delivery) — applied on BOTH legs
  exchangeChargesPct: 0.00297,
  sebiFeePerCrore: 10, // ₹10 per crore of turnover
  stampDutyBuyPct: 0.015, // buy side only
  gstPct: 18, // on brokerage + exchange charges
  dpChargePerSellScripDay: 13.5, // + GST, per sell, per scrip, per day
  slippageHalfSpreadBp: 0, // caller supplies observed half-spread
  slippageFixedBp: 10,
} as const;

export interface CostInput {
  side: 'BUY' | 'SELL';
  price: number;
  qty: number;
  /** observed half-spread in bp; 0 if unknown (fixed 10bp still applies) */
  halfSpreadBp?: number;
}

export interface CostBreakdown {
  turnover: number;
  brokerage: number;
  stt: number;
  exch_charges: number;
  gst: number;
  stamp: number;
  sebi_fee: number;
  dp_charge: number;
  slippage: number;
  total: number;
}

export function computeCosts(inp: CostInput): CostBreakdown {
  const turnover = inp.price * inp.qty;
  const brokerage = COST_RATES.brokerageDelivery;
  const stt = turnover * (COST_RATES.sttPct / 100);
  const exch_charges = turnover * (COST_RATES.exchangeChargesPct / 100);
  const gstBase = brokerage + exch_charges;
  const gst = gstBase * (COST_RATES.gstPct / 100);
  const stamp = inp.side === 'BUY' ? turnover * (COST_RATES.stampDutyBuyPct / 100) : 0;
  const sebi_fee = (turnover / 1_00_00_000) * COST_RATES.sebiFeePerCrore;
  const dpChargeBase = inp.side === 'SELL' ? COST_RATES.dpChargePerSellScripDay : 0;
  const dp_charge = dpChargeBase * (1 + COST_RATES.gstPct / 100);
  const spreadBp = (inp.halfSpreadBp ?? 0) + COST_RATES.slippageFixedBp;
  const slippage = turnover * (spreadBp / 10_000);
  const total = brokerage + stt + exch_charges + gst + stamp + sebi_fee + dp_charge + slippage;
  return { turnover, brokerage, stt, exch_charges, gst, stamp, sebi_fee, dp_charge, slippage, total };
}

/** Cost as a fraction of turnover — useful for expectancy-per-trade math. */
export function costFraction(inp: CostInput): number {
  const c = computeCosts(inp);
  return inp.price * inp.qty > 0 ? c.total / (inp.price * inp.qty) : 0;
}

/** Round-trip (buy then sell at the same price/qty) cost fraction — a quick
 * "how much edge do I need just to break even" number. */
export function roundTripCostFraction(price: number, qty: number, halfSpreadBp = 0): number {
  const buy = computeCosts({ side: 'BUY', price, qty, halfSpreadBp });
  const sell = computeCosts({ side: 'SELL', price, qty, halfSpreadBp });
  const turnover = price * qty;
  return turnover > 0 ? (buy.total + sell.total) / turnover : 0;
}
