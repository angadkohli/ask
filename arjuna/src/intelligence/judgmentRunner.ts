// Drains the unjudged items queue: match memos, call the judgment layer,
// route deterministically (spec §4.1).
import { query } from '../db.js';
import { log } from '../log.js';
import { judgeItem } from '../ai/judge.js';
import { routeJudgment } from '../deterministic/routing.js';
import { getInstrumentMemos, getMarketMemo, getPortfolioRules } from '../memoService.js';
import { next48hEvents } from '../ingest/macroCalendar.js';
import { activeRegimeTags } from './regimeService.js';
import { sendInstant } from '../stateEngine.js';
import { onThesisChallenge } from '../deterministic/states.js';
import { getState, setState } from '../stateEngine.js';
import type { Memo } from '../memoslib/loader.js';

interface ItemRow {
  id: number;
  source_rung: number;
  source_name: string;
  url: string;
  title: string;
  body_excerpt: string;
  tags: string[] | null;
  published_at: Date | null;
}

function matchMemos(item: ItemRow, memos: Memo[]): Memo[] {
  const text = `${item.title} ${item.body_excerpt}`.toLowerCase();
  const matched = memos.filter((m) => {
    if (item.tags?.includes(m.symbol)) return true;
    const names = [m.symbol.toLowerCase(), m.exchange_symbol.toLowerCase().replace('.ns', '')];
    // memo news queries as match hints
    const queryHit = m.newsQueries.some((q) => text.includes(q.toLowerCase()));
    return names.some((n) => n.length >= 3 && text.includes(n)) || queryHit;
  });
  return matched;
}

export async function runJudgments(batchSize = 20): Promise<void> {
  const items = await query<ItemRow>(
    `SELECT id, source_rung, source_name, url, title, body_excerpt, tags, published_at
     FROM items WHERE judged=false ORDER BY source_rung ASC, ingested_at ASC LIMIT $1`,
    [batchSize]
  );
  if (!items.rowCount) return;
  const memos = getInstrumentMemos();
  const market = getMarketMemo();
  const rules = getPortfolioRules();
  const regimes = await activeRegimeTags();
  const events = await next48hEvents();

  for (const item of items.rows) {
    const matched = matchMemos(item, memos);
    const targets: Memo[] = matched.length ? matched : market ? [market] : [];
    try {
      for (const memo of targets) {
        const j = await judgeItem(
          { memo, portfolioRules: rules, activeRegimes: regimes, next48hEvents: events },
          {
            title: item.title,
            body_excerpt: item.body_excerpt ?? '',
            source_name: item.source_name,
            source_rung: item.source_rung,
            url: item.url,
            published_at: item.published_at?.toISOString() ?? null,
          }
        );
        if (!j) {
          log.warn('judge', `item ${item.id}: parse failure after retry — skipped`);
          continue;
        }
        const route = routeJudgment(j);
        await query(
          `INSERT INTO judgments(item_id, memo_symbol, relevance, trigger_matched, thesis_impact,
             one_line, suggested_action, confidence, policy_channel, event)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [
            item.id,
            memo.symbol,
            j.relevance,
            j.trigger_matched,
            j.thesis_impact,
            j.one_line,
            j.suggested_action,
            j.confidence,
            j.policy_channel,
            JSON.stringify(j.event),
          ]
        );
        // Deterministic router consumes event_type FIRST (spec §4.1)
        if (route.toCorporateActions && !memo.isMarket) {
          await query(
            `INSERT INTO corporate_actions(symbol, ca_type, ratio, ex_date, details, applied)
             VALUES($1,'pending_review',NULL,NULL,$2,false)`,
            [memo.symbol, JSON.stringify({ from_item: item.id, title: item.title, event: j.event })]
          );
        }
        if (route.toEventCalendar && !memo.isMarket) {
          await query(
            `INSERT INTO events_calendar(event_at, name, importance, region, source)
             VALUES(now() + interval '1 day', $1, 2, 'india', 'judgment')`,
            [`${memo.symbol}: ${j.event.event_type} — ${item.title.slice(0, 80)}`]
          );
        }
        if (route.engagesStateMachinery && !memo.isMarket) {
          // 'breaks' → instant + state machinery; auto path raises AT_RISK,
          // BROKEN requires human confirmation (spec §6.1).
          const st = await getState(memo.symbol);
          const t = onThesisChallenge(st);
          if (t.changed) await setState(memo.symbol, st, t.next, 'JUDGMENT_BREAKS', j.one_line, memo.version);
          await sendInstant(
            `${memo.symbol}:breaks`,
            `🔴 ${memo.symbol} — judgment says thesis BREAKS (${j.confidence}): ${j.one_line}\nSource rung ${item.source_rung}: ${item.title}\nState → THESIS_AT_RISK. Confirm with /mark_broken ${memo.symbol} or review.`,
            { isStateTransition: true }
          );
        } else if (route.channel === 'instant') {
          await sendInstant(
            `${memo.symbol}:high:${j.event.event_type}`,
            `⚡ ${memo.symbol} high relevance (${j.trigger_matched}): ${j.one_line}\nImpact: ${j.thesis_impact} · action: ${j.suggested_action} · rung ${item.source_rung}`
          );
        }
        // medium → digest picks it up from judgments table; low/noise → journal only
      }
    } catch (e) {
      log.error('judge', `item ${item.id}: ${(e as Error).message}`);
    } finally {
      await query(`UPDATE items SET judged=true WHERE id=$1`, [item.id]);
    }
  }
}
