// Wires memo zone state to the PAPER/LIVE_SIGNAL engines by strategy phase
// (spec §8.1: "same pipeline vs live prices"). A separate worker rather than
// a stateEngine.ts hook, to avoid a stateEngine→proposal→stateEngine import
// cycle (proposal.ts reads stateEngine.getState). Runs on the price-cycle
// cadence; the risk gauntlet's R10 duplicate-proposal check (same
// symbol+strategy within 1 day) is what prevents re-firing every 15 minutes
// while price sits inside a zone — this scanner itself has no cooldown.
import { getInstrumentMemos } from '../memoService.js';
import { zonesAt } from '../deterministic/zones.js';
import { latestQuote } from '../ingest/marketData.js';
import { currentPhase, loadStrategies } from './gateStatus.js';
import { runPaperProposal } from './paperEngine.js';
import { runLiveSignalProposal } from './liveSignalEngine.js';
import { getPortfolioRulesParsed } from '../portfolio/rules.js';
import { log } from '../log.js';

const MODE_RANK: Record<string, number> = { OBSERVE: 0, PAPER: 1, LIVE_SIGNAL: 2, LIVE_AUTO: 3 };
const PHASE_TO_MODE: Record<string, string> = { PH4: 'OBSERVE', PH5: 'OBSERVE', PH6: 'PAPER', PH7: 'LIVE_SIGNAL', PH8: 'LIVE_AUTO' };

/** A strategy's config max_mode (strategies.json) is a hard ceiling on top
 * of whatever its earned phase would otherwise permit (spec §8.1: modes are
 * per-strategy; §5.1: TRADE strategies stay max_mode=PAPER "until
 * promoted" — that promotion is an owner edit to config, not automatic). */
export function modeAllowed(phase: string, maxMode: string): boolean {
  const earned = PHASE_TO_MODE[phase] ?? 'OBSERVE';
  return MODE_RANK[earned] <= MODE_RANK[maxMode];
}

export async function scanForSignals(): Promise<void> {
  const strategies = loadStrategies();
  const memos = getInstrumentMemos();
  const rules = await getPortfolioRulesParsed();

  for (const s of strategies) {
    if (s.book !== 'INVEST' || !s.memo_symbols?.length) continue;
    const phase = await currentPhase(s.strategy_id);
    if (phase !== 'PH6' && phase !== 'PH7') continue;
    if (!modeAllowed(phase, s.max_mode)) {
      log.info('signal_scanner', `${s.strategy_id}: phase ${phase} exceeds configured max_mode ${s.max_mode} — skipped`);
      continue;
    }

    for (const symbol of s.memo_symbols) {
      const memo = memos.find((m) => m.symbol === symbol);
      if (!memo) continue;
      const quote = await latestQuote(memo.exchange_symbol);
      if (!quote) continue;
      const inZones = zonesAt(quote.price, memo.zones);
      if (!inZones.includes('accumulate') && !inZones.includes('strong_buy')) continue;

      // Tranche budget derives from the owner's real asset base; until
      // total_financial_assets_ref is set (>0), qty resolves to 0 and no
      // proposal fires — conservative by construction, never a guessed size.
      const trancheBudget = (rules.total_financial_assets_ref * (rules.satellite_direct_equity_cap_pct / 100)) / 3;
      const trancheQty = quote.price > 0 ? Math.floor(trancheBudget / quote.price) : 0;
      if (trancheQty <= 0) continue;

      const input = {
        memo,
        book: 'INVEST' as const,
        strategyId: s.strategy_id,
        side: 'BUY' as const,
        zoneTrancheQty: trancheQty,
        stopDistance: 0, // INVEST book has no stop — R06 uses R06_investTrancheOk instead
        forecastId: null,
        convictionAllowed: false,
        isTradeEntry: false,
        withinEventWindow: false,
      };
      if (phase === 'PH6') {
        const r = await runPaperProposal(input);
        log.info('signal_scanner', `${symbol} PH6 paper proposal: ${r.filled ? `filled #${r.txnId}` : `not filled (${r.reason})`}`);
      } else {
        const r = await runLiveSignalProposal(input);
        log.info('signal_scanner', `${symbol} PH7 live signal: ${r.sent ? 'sent' : `not sent (${r.reason})`}`);
      }
    }
  }
}
