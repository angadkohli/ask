// LIVE_SIGNAL engine (PH7, spec §8.1): "real sized instructions; human
// executes; ACTED → pending txn → reconciled." Small capital (≤10% of
// intended sleeve — enforced via portfolio_rules headroom, not here). No
// broker code exists anywhere in this build (PH8) — the human places the
// order in their own broker app; this system only proposes, sizes, and
// then records what the human reports back.
import { query } from '../db.js';
import { buildProposal, type ProposalInput } from './proposal.js';
import { sendTelegram } from '../telegram/send.js';
import { num } from '../util/text.js';

export interface LiveSignalResult {
  sent: boolean;
  decisionRecordId: number;
  reason?: string;
}

export async function runLiveSignalProposal(inp: Omit<ProposalInput, 'mode'>): Promise<LiveSignalResult> {
  const proposal = await buildProposal({ ...inp, mode: 'LIVE_SIGNAL' });
  if (!proposal.passed || !proposal.sizing || !proposal.price) {
    return {
      sent: false,
      decisionRecordId: proposal.decisionRecordId,
      reason: proposal.failures.map((f) => f.reason_code).join(',') || 'NO_PRICE',
    };
  }
  const text = [
    `🎯 LIVE SIGNAL — ${inp.side} ${proposal.sizing.qty} ${inp.memo.symbol} @ ~${num(proposal.price, 2)}`,
    `Strategy: ${inp.strategyId} · sizing bound by: ${proposal.sizing.binding}`,
    `This is a sized instruction for YOU to execute in your own broker app — ARJUNA places no orders (PH8 not built).`,
    `Reply "ACTED <fill price>" after you execute (e.g. "ACTED 3142.5"), or "SKIPPED <reason>" if you don't take it.`,
  ].join('\n');
  // link the alert's journal row to this decision_record so a plain ACTED
  // reply can find the sizing without re-parsing free text (spec §7.0/§6.3)
  await query(
    `INSERT INTO journal(kind, memo_symbol, content, price_at_alert, decision_record_id)
     VALUES('live_signal',$1,$2,$3,$4)`,
    [inp.memo.symbol, text, proposal.price, proposal.decisionRecordId]
  );
  await sendTelegram(text, { skipJournal: true }); // already journaled above with the decision_record link
  await query(`UPDATE decision_records SET approval='SENT_AWAITING_HUMAN' WHERE id=$1`, [proposal.decisionRecordId]);
  return { sent: true, decisionRecordId: proposal.decisionRecordId };
}
