// Orchestrates zone/state checks per price cycle (spec §6.1, §7.4).
// Deterministic decisions come from src/deterministic; this module wires
// them to DB, memos and Telegram.
import { query, getFlag } from './db.js';
import { env } from './env.js';
import { log } from './log.js';
import { sendTelegram } from './telegram/send.js';
import { getInstrumentMemos } from './memoService.js';
import { latestQuote, fetchAndStoreQuotes } from './ingest/marketData.js';
import { detectCrossings, nearestZone, type MemoZones } from './deterministic/zones.js';
import {
  onPriceBelowThesisBreak,
  breachInvestigation,
  buysSuspended,
  type StateRecord,
  type InstrumentState,
} from './deterministic/states.js';
import { decideAlert } from './deterministic/alertPolicy.js';
import { checkSufficiency } from './deterministic/sufficiency.js';
import { caExplainsMove, type CorporateAction, type CaType } from './deterministic/corporateActions.js';
import { num, pct } from './util/text.js';
import type { Memo } from './memoslib/loader.js';

export async function getState(symbol: string): Promise<StateRecord & { memo_version: string | null }> {
  const r = await query<{ state: InstrumentState; substate: 'MARKET_DRIVEN' | null; memo_version: string | null }>(
    `SELECT state, substate, memo_version FROM instrument_state WHERE symbol=$1`,
    [symbol]
  );
  if (!r.rows[0]) return { state: 'NORMAL', substate: null, memo_version: null };
  return r.rows[0];
}

export async function setState(
  symbol: string,
  from: StateRecord,
  to: StateRecord,
  reasonCode: string,
  detail: string,
  memoVersion?: string
): Promise<void> {
  await query(
    `INSERT INTO instrument_state(symbol, state, substate, memo_version) VALUES($1,$2,$3,$4)
     ON CONFLICT(symbol) DO UPDATE SET state=$2, substate=$3, memo_version=COALESCE($4, instrument_state.memo_version)`,
    [symbol, to.state, to.substate, memoVersion ?? null]
  );
  await query(
    `INSERT INTO state_transitions(symbol, from_state, to_state, substate, reason_code, detail)
     VALUES($1,$2,$3,$4,$5,$6)`,
    [symbol, from.state, to.state, to.substate, reasonCode, detail]
  );
  log.info('state', `${symbol}: ${from.state} → ${to.state}${to.substate ? `/${to.substate}` : ''} (${reasonCode})`);
}

async function instantAlertsSentToday(): Promise<number> {
  const r = await query<{ n: string }>(
    `SELECT count(*) AS n FROM journal WHERE kind='instant' AND sent_at::date = (now() AT TIME ZONE 'Asia/Kolkata')::date`
  );
  return Number(r.rows[0]?.n ?? 0);
}

async function lastAlertFor(key: string): Promise<Date | null> {
  const r = await query<{ sent_at: Date }>(
    `SELECT sent_at FROM journal WHERE kind='instant' AND memo_symbol=$1 ORDER BY sent_at DESC LIMIT 1`,
    [key]
  );
  return r.rows[0]?.sent_at ?? null;
}

export async function sendInstant(
  key: string,
  text: string,
  opts: { isStateTransition?: boolean; isMalfunction?: boolean; price?: number } = {}
): Promise<void> {
  const mutedUntilRaw = await getFlag('muted_until');
  const verdict = decideAlert({
    sentInstantToday: await instantAlertsSentToday(),
    dailyCap: env.ALERT_DAILY_CAP,
    lastSameKeyAt: await lastAlertFor(key),
    now: new Date(),
    isStateTransition: opts.isStateTransition ?? false,
    isMalfunction: opts.isMalfunction ?? false,
    mutedUntil: mutedUntilRaw ? new Date(Number(mutedUntilRaw)) : null,
  });
  if (verdict === 'send') {
    await sendTelegram(text, { kind: 'instant', memoSymbol: key, priceAtAlert: opts.price });
  } else if (verdict === 'digest_overflow') {
    await query(`INSERT INTO journal(kind, memo_symbol, content, price_at_alert) VALUES('overflow',$1,$2,$3)`, [
      key,
      text,
      opts.price ?? null,
    ]);
  } else {
    log.info('alerts', `${key}: ${verdict}`);
  }
}

/** Memo action line for a zone crossing (pre-written in the memo §2). */
function memoActionLine(memo: Memo, zone: string): string {
  const map: Record<string, RegExp> = {
    accumulate: /BELOW [\d,]+ \(accumulate[^)]*\):?\s*"([^"]+)"/i,
    strong_buy: /BELOW [\d,]+ \(strong buy[^)]*\):?\s*"([^"]+)"/i,
    trim: /ABOVE [\d,]+[^:]*:\s*"([^"]+)"/i,
  };
  const re = map[zone];
  if (!re) return '';
  const m = memo.body.match(re);
  return m ? m[1] : '';
}

async function unjudgedFilings24h(symbol: string): Promise<number> {
  const r = await query<{ n: string }>(
    `SELECT count(*) AS n FROM items WHERE source_rung=1 AND judged=false
     AND $1 = ANY(tags) AND ingested_at > now() - interval '24 hours'`,
    [symbol]
  );
  return Number(r.rows[0]?.n ?? 0);
}

async function pendingCa(symbol: string): Promise<CorporateAction | null> {
  const r = await query<{ symbol: string; ca_type: CaType; ratio: string | null; ex_date: string }>(
    `SELECT symbol, ca_type, ratio, ex_date::text FROM corporate_actions WHERE symbol=$1 AND applied=false LIMIT 1`,
    [symbol]
  );
  return r.rows[0] ? { ...r.rows[0], details: {} } : null;
}

/** The every-15-minutes price cycle body for memo instruments (spec §3.1). */
export async function runPriceCycle(): Promise<void> {
  const memos = getInstrumentMemos();
  const symbols = memos.map((m) => m.exchange_symbol).filter(Boolean);
  if (symbols.length === 0) return;
  await fetchAndStoreQuotes(symbols, 'in_session');
  for (const memo of memos) {
    await checkInstrument(memo);
  }
}

export async function checkInstrument(memo: Memo): Promise<void> {
  const sym = memo.exchange_symbol;
  const cur = await latestQuote(sym);
  if (!cur) return;
  const prevRow = await query<{ price: string }>(
    `SELECT price FROM quotes WHERE symbol=$1 AND quality_flag='ok' AND price IS NOT NULL
     ORDER BY captured_at DESC OFFSET 1 LIMIT 1`,
    [sym]
  );
  if (!prevRow.rows[0]) return;
  const prev = Number(prevRow.rows[0].price);
  const state = await getState(memo.symbol);

  // Zone crossings (with cooldown; state transitions exempt)
  const crossings = detectCrossings(prev, cur.price, memo.zones);
  for (const c of crossings) {
    if (c.zone === 'thesis_break' && c.direction === 'into') {
      const t = onPriceBelowThesisBreak(state);
      if (t.changed) {
        await setState(memo.symbol, state, t.next, t.reason_code, `price ${cur.price} < ${memo.zones.thesis_break_below}`, memo.version);
        await sendInstant(
          `${memo.symbol}:breach`,
          `🚨 ${memo.symbol} PRICE_BREACH — ${num(cur.price, 2)} below thesis-break ${num(c.level)}. Buys suspended. Breach Investigation running.`,
          { isStateTransition: true, price: cur.price }
        );
        await runBreachInvestigation(memo);
      }
      continue;
    }
    if (c.direction !== 'into' || c.zone === 'thesis_break') continue;
    const action = memoActionLine(memo, c.zone);
    const suspended = buysSuspended(state);
    const suff = checkSufficiency({
      unjudgedFilings24h: await unjudgedFilings24h(memo.symbol),
      unappliedCorporateActions: (await pendingCa(memo.symbol)) ? 1 : 0,
      quoteQuality: 'ok',
    });
    const lines = [
      `📍 ${memo.symbol} crossed into ${c.zone.toUpperCase()} zone (${num(c.level)}) at ${num(cur.price, 2)}.`,
      action ? `Memo action: ${action}` : '',
      `State: ${state.state}${suspended ? ' — buys suspended' : ''} · Sufficiency: ${suff.sufficient ? 'ok' : suff.reason_codes.join(',')}`,
      `Headroom: OBSERVE mode — no position tracking until PH4.`,
      (c.zone === 'accumulate' || c.zone === 'strong_buy') && memo.contrarian
        ? `⚖️ Contrarian check:\n${memo.contrarian}`
        : '',
    ].filter(Boolean);
    await sendInstant(`${memo.symbol}:${c.zone}:${c.direction}`, lines.join('\n'), { price: cur.price });
  }
}

/** Breach Investigation (spec §6.1): runs within one cycle of PRICE_BREACH. */
export async function runBreachInvestigation(memo: Memo): Promise<void> {
  const sym = memo.exchange_symbol;
  const state = await getState(memo.symbol);
  const cur = await latestQuote(sym);
  if (!cur) return;
  const dayRow = await query<{ price: string }>(
    `SELECT price FROM quotes WHERE symbol=$1 AND quality_flag='ok' AND price IS NOT NULL
       AND captured_at < now() - interval '20 hours' ORDER BY captured_at DESC LIMIT 1`,
    [sym]
  );
  const dayAgo = dayRow.rows[0] ? Number(dayRow.rows[0].price) : cur.price;
  const instrumentChangePct = dayAgo ? ((cur.price - dayAgo) / dayAgo) * 100 : 0;

  // (a) corporate action check
  const ca = await pendingCa(memo.symbol);
  const corporateActionExplains = ca ? caExplainsMove(dayAgo, cur.price, ca) : false;

  // (b) market-wide check via memo's sector/main index
  const idx = await latestQuote('^NSEI');
  const indexChangePct = idx?.change_pct ?? null;

  // (c) 14-day judgment sweep vs thesis claims
  const sweep = await query<{ n: string }>(
    `SELECT count(*) AS n FROM judgments
     WHERE memo_symbol=$1 AND created_at > now() - interval '14 days'
       AND (thesis_impact='breaks' OR (thesis_impact='challenges' AND confidence='high'))`,
    [memo.symbol]
  );
  const sweepFoundChallenge = Number(sweep.rows[0]?.n ?? 0) > 0;

  const result = breachInvestigation(state, {
    corporateActionExplains,
    indexChangePct,
    instrumentChangePct,
    sweepFoundChallenge,
  });
  if (result.changed) {
    await setState(memo.symbol, state, result.next, result.reason_code, `breach investigation`, memo.version);
  }
  const report = [
    `🔎 Breach Report — ${memo.symbol}`,
    `Price: ${num(cur.price, 2)} (${pct(instrumentChangePct)} vs prior close) · Index: ${pct(indexChangePct)}`,
    `Corporate action explains: ${corporateActionExplains ? 'YES — false breach, state reverted' : 'no'}`,
    `Market-driven: ${result.reason_code === 'MARKET_DRIVEN' ? 'YES (substate tagged; /reset_breach available if triggers intact)' : 'no'}`,
    `14-day judgment sweep: ${sweepFoundChallenge ? 'thesis challenge found → THESIS_AT_RISK' : 'no high-confidence challenges'}`,
    `Resulting state: ${result.next.state}${result.next.substate ? '/' + result.next.substate : ''}`,
  ].join('\n');
  await sendInstant(`${memo.symbol}:breach_report`, report, { isStateTransition: true, price: cur.price });
}
