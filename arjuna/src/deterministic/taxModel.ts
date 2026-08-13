// Tax provisioning (spec §8.4): "net expectancy is post-tax." TRADE book
// STCG 20% on gains realized <12m; INVEST LTCG 12.5% on gains realized
// >12m (₹1.25L exemption ignored — conservative by construction). Pure math.
export const STCG_RATE_PCT = 20; // TRADE book, holding < 12 months
export const LTCG_RATE_PCT = 12.5; // INVEST book, holding >= 12 months
export const HOLDING_MONTHS_THRESHOLD = 12;

export type Book = 'INVEST' | 'TRADE';

function monthsHeld(buyDate: string, sellDate: string): number {
  const [by, bm, bd] = buyDate.split('-').map(Number);
  const [sy, sm, sd] = sellDate.split('-').map(Number);
  let months = (sy - by) * 12 + (sm - bm);
  if (sd < bd) months -= 1;
  return months;
}

export interface TaxLot {
  qty: number;
  costPerShare: number;
  buyDate: string;
}

export interface TaxInput {
  book: Book;
  sellDate: string;
  sellPricePerShare: number;
  lots: TaxLot[]; // FIFO-consumed lots being sold (from positions.ts)
}

export interface TaxResult {
  gain: number;
  isLongTerm: boolean;
  ratePct: number;
  provision: number;
}

/** Tax provision for one sell, treating the whole sold quantity under the
 * holding period of its (FIFO) oldest-consumed lot — conservative: if any
 * part of the sale is short-term, the classification uses that lot's term.
 * Callers wanting per-lot precision should call this once per lot. */
export function taxProvisionForLot(inp: TaxInput & { lot: TaxLot }): TaxResult {
  const { lot, sellDate, sellPricePerShare, book } = inp;
  const gain = (sellPricePerShare - lot.costPerShare) * lot.qty;
  const held = monthsHeld(lot.buyDate, sellDate);
  const isLongTerm = held >= HOLDING_MONTHS_THRESHOLD;
  // TRADE book strategies are inherently short-horizon (spec §5.1: horizon
  // floor >= 7 days, but the book itself is taxed as STCG regardless of the
  // rare >12m hold, since TRADE book positions carry time-stops at 2x
  // intended holding window — spec §5.3 — so a >12m TRADE hold is already
  // an exit-discipline failure, not a tax-planning event).
  const ratePct = book === 'TRADE' ? STCG_RATE_PCT : isLongTerm ? LTCG_RATE_PCT : STCG_RATE_PCT;
  const provision = gain > 0 ? gain * (ratePct / 100) : 0; // losses provision 0; netting is a filing-time concern
  return { gain, isLongTerm, ratePct, provision };
}

/** Sum provisions across multiple lots consumed by one sell (from FIFO). */
export function taxProvisionForSale(
  book: Book,
  sellDate: string,
  sellPricePerShare: number,
  consumedLots: TaxLot[]
): number {
  return consumedLots.reduce(
    (sum, lot) => sum + taxProvisionForLot({ book, sellDate, sellPricePerShare, lots: [], lot }).provision,
    0
  );
}

/** Post-tax return, given pre-tax return and total provisioned tax as a
 * fraction of gain — used to compare a strategy's post-tax TWR to TRI
 * (spec §8.4: "promotion gates use post-tax strategy returns vs pre-tax
 * benchmark TRI — conservative by construction"). */
export function postTaxReturn(preTaxReturn: number, effectiveTaxRatePct: number): number {
  return preTaxReturn > 0 ? preTaxReturn * (1 - effectiveTaxRatePct / 100) : preTaxReturn;
}
