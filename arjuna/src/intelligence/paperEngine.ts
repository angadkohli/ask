// PAPER engine (PH6, spec §8.1/§8.6): "full pipeline vs live prices;
// simulated fills with FULL cost model + taxes; paper ledger = same schema,
// mode='PAPER'." A paper fill is instant and self-confirmed — there is no
// human execution step, unlike LIVE_SIGNAL.
import { query } from '../db.js';
import { buildProposal, type ProposalInput } from './proposal.js';
import { createPendingTransaction, confirmTransaction, DEFAULT_ACCOUNT_ID } from '../portfolio/ledger.js';
import { sendTelegram } from '../telegram/send.js';
import { num } from '../util/text.js';

export interface PaperFillResult {
  filled: boolean;
  txnId: number | null;
  reason?: string;
}

export async function runPaperProposal(inp: Omit<ProposalInput, 'mode'>): Promise<PaperFillResult> {
  const proposal = await buildProposal({ ...inp, mode: 'PAPER' });
  if (!proposal.passed || !proposal.sizing || !proposal.price) {
    return { filled: false, txnId: null, reason: proposal.failures.map((f) => f.reason_code).join(',') || 'NO_PRICE' };
  }
  const txnId = await createPendingTransaction({
    accountId: `${DEFAULT_ACCOUNT_ID}_paper`,
    symbol: inp.memo.symbol,
    side: inp.side,
    qty: proposal.sizing.qty,
    price: proposal.price,
    strategyId: inp.strategyId,
    forecastId: inp.forecastId,
    memoVersion: inp.memo.version,
    mode: 'PAPER',
  });
  await confirmTransaction(txnId); // paper fills instantly — no human step
  await query(`UPDATE decision_records SET approval='PAPER_AUTO_FILLED', order_id=NULL, outcome_ref=$2 WHERE id=$1`, [
    proposal.decisionRecordId,
    String(txnId),
  ]);
  await sendTelegram(
    `📝 PAPER fill: ${inp.side} ${proposal.sizing.qty} ${inp.memo.symbol} @ ${num(proposal.price, 2)} (${inp.strategyId}). Simulated — no real order placed.`,
    { kind: 'paper_fill', memoSymbol: inp.memo.symbol, priceAtAlert: proposal.price, skipJournal: false }
  );
  return { filled: true, txnId };
}

export async function ensurePaperAccount(): Promise<void> {
  await query(
    `INSERT INTO accounts(id, broker, label) VALUES($1,'paper','Paper simulation (PH6)')
     ON CONFLICT(id) DO NOTHING`,
    [`${DEFAULT_ACCOUNT_ID}_paper`]
  );
}
