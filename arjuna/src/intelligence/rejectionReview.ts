// Rejection engine 90-day counterfactual job (spec §6.6): "90-day job fills
// counterfactual price/would-have P&L. Quarterly report: 'rejected-but-
// would-have-worked' vs 'rightly rejected' — the empirical answer to
// too-tight/too-loose gates."
import { query } from '../db.js';
import { latestQuote } from '../ingest/marketData.js';
import { log } from '../log.js';
import { getInstrumentMemos } from '../memoService.js';

export async function fillDueRejectionCounterfactuals(): Promise<number> {
  const due = await query<{ id: number; symbol: string; price_at_rejection: string | null; ts: Date; proposal_json: { side?: 'BUY' | 'SELL' } }>(
    `SELECT id, symbol, price_at_rejection, ts, proposal_json FROM rejections
     WHERE review_price_90d IS NULL AND ts <= now() - interval '90 days'`
  );
  const memos = getInstrumentMemos();
  let filled = 0;
  for (const rej of due.rows) {
    const memo = memos.find((m) => m.symbol === rej.symbol);
    const quote = memo ? await latestQuote(memo.exchange_symbol) : null;
    if (!quote || rej.price_at_rejection === null) continue; // no fabricated counterfactuals
    const entryPrice = Number(rej.price_at_rejection);
    const side = rej.proposal_json?.side ?? 'BUY';
    const wouldHavePnlPct = side === 'BUY' ? ((quote.price - entryPrice) / entryPrice) * 100 : ((entryPrice - quote.price) / entryPrice) * 100;
    await query(`UPDATE rejections SET review_price_90d=$2, would_have_pnl=$3 WHERE id=$1`, [
      rej.id,
      quote.price,
      wouldHavePnlPct,
    ]);
    filled++;
  }
  if (filled) log.info('rejection_review', `filled ${filled} 90-day counterfactuals`);
  return filled;
}

export interface RejectionReviewSummary {
  wouldHaveWorked: number;
  rightlyRejected: number;
  totalReviewed: number;
}

/** Quarterly synthesis input: "rejected-but-would-have-worked" vs "rightly
 * rejected" (spec §6.6). A BUY rejection "would have worked" if the 90-day
 * counterfactual P&L is positive. */
export async function summarizeRejectionReview(sinceDays = 90): Promise<RejectionReviewSummary> {
  const r = await query<{ would_have_pnl: string }>(
    `SELECT would_have_pnl FROM rejections WHERE would_have_pnl IS NOT NULL AND ts > now() - interval '${Number(sinceDays)} days'`
  );
  const wouldHaveWorked = r.rows.filter((row) => Number(row.would_have_pnl) > 0).length;
  return { wouldHaveWorked, rightlyRejected: r.rows.length - wouldHaveWorked, totalReviewed: r.rows.length };
}
