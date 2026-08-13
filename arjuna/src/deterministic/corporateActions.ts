// Corporate-actions engine (spec §6.2), pure math. "A split is never a 50%
// loss." Adjustment factors normalize the historical series so zone/state
// checks and base rates always run on an adjusted series.
export type CaType =
  | 'split'
  | 'bonus'
  | 'dividend'
  | 'rights'
  | 'merger'
  | 'demerger'
  | 'spinoff'
  | 'symbol_change';

export interface CorporateAction {
  symbol: string;
  ca_type: CaType;
  /** e.g. '1:4' bonus (1 new per 4 held), '1:2' split (face split factor 2), dividend amount in details */
  ratio: string | null;
  ex_date: string; // YYYY-MM-DD
  details?: Record<string, unknown>;
}

/** Price adjustment factor for quotes BEFORE ex-date: adjusted = raw * factor.
 * bonus a:b → holders get a new shares per b held → factor b/(a+b).
 * split with ratio old:new face → factor new/old (e.g. '10:2' → 0.2)…
 * We standardize: ratio 'a:b' for bonus means a-per-b; for split it means
 * old_face:new_face. Dividends do not adjust price history here (delivery
 * cash flows are handled in the PH4 ledger). */
export function priceAdjustmentFactor(ca: CorporateAction): number {
  if (!ca.ratio) return 1;
  const m = ca.ratio.match(/^(\d+(?:\.\d+)?)[:\/](\d+(?:\.\d+)?)$/);
  if (!m) return 1;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a <= 0 || b <= 0) return 1;
  switch (ca.ca_type) {
    case 'bonus':
      return b / (a + b);
    case 'split':
      return b / a; // old_face:new_face, e.g. 10:2 → 0.2
    default:
      return 1;
  }
}

export interface QuotePoint {
  date: string; // YYYY-MM-DD
  price: number;
  adj_factor: number;
}

/** Apply a corporate action to a quote series: every point strictly before
 * ex_date gets its adj_factor multiplied. Returns a new series. */
export function applyToSeries(series: QuotePoint[], ca: CorporateAction): QuotePoint[] {
  const f = priceAdjustmentFactor(ca);
  if (f === 1) return series.map((p) => ({ ...p }));
  return series.map((p) =>
    p.date < ca.ex_date ? { ...p, adj_factor: p.adj_factor * f } : { ...p }
  );
}

export function adjustedPrice(p: QuotePoint): number {
  return p.price * p.adj_factor;
}

/** Position transform (PH4 consumer; defined now per spec, tested by the
 * bonus-invariant CI test): qty and avg cost transform such that
 * qty*avgCost (investment value) is unchanged and market value at the
 * ex-date theoretical price is unchanged. */
export interface Position {
  qty: number;
  avgCost: number;
}

export function applyToPosition(pos: Position, ca: CorporateAction): Position {
  const f = priceAdjustmentFactor(ca);
  if (f === 1) return { ...pos };
  // price scales by f ⇒ share count scales by 1/f; cost basis is conserved.
  return { qty: pos.qty / f, avgCost: pos.avgCost * f };
}

/** Does this CA explain an observed raw-price drop? (Breach Investigation
 * step (a).) True when the theoretical adjusted move is small even though
 * the raw move looked like a breach. */
export function caExplainsMove(rawPrevPrice: number, rawCurrPrice: number, ca: CorporateAction): boolean {
  const f = priceAdjustmentFactor(ca);
  if (f === 1) return false;
  const impliedAdjustedPrev = rawPrevPrice * f;
  if (impliedAdjustedPrev <= 0) return false;
  const residualMovePct = Math.abs((rawCurrPrice - impliedAdjustedPrev) / impliedAdjustedPrev) * 100;
  return residualMovePct < 5; // within normal daily noise once adjusted
}
