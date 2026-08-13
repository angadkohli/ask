// Inbound Telegram: long-polling command loop (spec §7.0). Answers ONLY
// TELEGRAM_CHAT_ID (§2.4); before the id is configured, /start prints the
// chat id to logs for the owner handshake.
import { env } from '../env.js';
import { log } from '../log.js';
import { query, getFlag, setFlag } from '../db.js';
import { sendTelegram } from './send.js';
import { getInstrumentMemos } from '../memoService.js';
import { latestQuote } from '../ingest/marketData.js';
import { nearestZone } from '../deterministic/zones.js';
import { getState, setState } from '../stateEngine.js';
import { onMarkBroken, onConfirmReview, onResetBreach } from '../deterministic/states.js';
import { num, pct } from '../util/text.js';
import { buildMorningReport } from '../reports/morning.js';

let offset = 0;
let running = false;

interface TgUpdate {
  update_id: number;
  message?: { chat: { id: number }; text?: string };
}

export function startBot(): void {
  if (running) return;
  running = true;
  void pollLoop();
}

async function pollLoop(): Promise<void> {
  while (running) {
    try {
      if (!env.TELEGRAM_BOT_TOKEN) {
        await new Promise((r) => setTimeout(r, 30_000));
        continue;
      }
      const res = await fetch(
        `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getUpdates?timeout=50&offset=${offset}`,
        { signal: AbortSignal.timeout(60_000) }
      );
      if (!res.ok) {
        await new Promise((r) => setTimeout(r, 10_000));
        continue;
      }
      const data = (await res.json()) as { ok: boolean; result: TgUpdate[] };
      for (const u of data.result ?? []) {
        offset = u.update_id + 1;
        await handleUpdate(u).catch((e) => log.error('bot', (e as Error).message));
      }
    } catch (e) {
      log.warn('bot', (e as Error).message);
      await new Promise((r) => setTimeout(r, 10_000));
    }
  }
}

async function handleUpdate(u: TgUpdate): Promise<void> {
  const text = u.message?.text?.trim();
  const chatId = u.message?.chat.id;
  if (!text || chatId === undefined) return;
  // Chat-id handshake: before TELEGRAM_CHAT_ID is set, /start logs the id.
  if (!env.TELEGRAM_CHAT_ID) {
    if (text === '/start') log.info('bot', `handshake: chat id is ${chatId} — set TELEGRAM_CHAT_ID and redeploy`);
    return;
  }
  if (String(chatId) !== env.TELEGRAM_CHAT_ID) return; // silence to strangers
  await handleCommand(text);
}

export async function handleCommand(text: string): Promise<void> {
  const [cmd, ...args] = text.split(/\s+/);
  const arg = args.join(' ');
  switch (cmd.toLowerCase()) {
    case '/start':
      await sendTelegram('ARJUNA online. 🕶 OBSERVE mode. /status all for the watchlist.');
      return;
    case '/status': {
      const memos = getInstrumentMemos();
      const targets = arg && arg !== 'all' ? memos.filter((m) => m.symbol.toLowerCase() === arg.toLowerCase()) : memos;
      if (!targets.length) {
        await sendTelegram(`No memo on file for '${arg}'. The only permitted output is: no thesis on file.`);
        return;
      }
      const lines: string[] = ['🕶 OBSERVE'];
      for (const m of targets) {
        const quote = await latestQuote(m.exchange_symbol);
        const st = await getState(m.symbol);
        if (quote) {
          const nz = nearestZone(quote.price, m.zones);
          lines.push(
            `${m.symbol} ${num(quote.price, 2)} (${pct(quote.change_pct ?? NaN)}) · ${Math.abs(nz.distPct).toFixed(1)}% ${nz.distPct >= 0 ? 'above' : 'below'} ${nz.zone} · ${st.state}${st.substate ? '/' + st.substate : ''} · memo v${m.version}`
          );
        } else {
          lines.push(`${m.symbol} (n/a) · ${st.state}`);
        }
      }
      await sendTelegram(lines.join('\n'));
      return;
    }
    case '/zones': {
      const lines = getInstrumentMemos().map(
        (m) =>
          `${m.symbol}: accumulate <${num(m.zones.accumulate_below)} · strong <${num(m.zones.strong_buy_below)} · trim >${num(m.zones.trim_above)} · break <${num(m.zones.thesis_break_below)}`
      );
      await sendTelegram(lines.join('\n') || 'No memos loaded.');
      return;
    }
    case '/flows': {
      const r = await query<{ trade_date: string; fii_net_cr: string; dii_net_cr: string }>(
        `SELECT trade_date::text, fii_net_cr, dii_net_cr FROM fii_dii ORDER BY trade_date DESC LIMIT 5`
      );
      const lines = r.rows.map(
        (x) => `${x.trade_date}: FII ₹${num(Number(x.fii_net_cr))} Cr · DII ₹${num(Number(x.dii_net_cr))} Cr`
      );
      await sendTelegram(lines.join('\n') || 'Flows: (n/a)');
      return;
    }
    case '/calendar': {
      const r = await query<{ event_at: Date; name: string; region: string }>(
        `SELECT event_at, name, region FROM events_calendar WHERE event_at > now() ORDER BY event_at LIMIT 10`
      );
      const lines = r.rows.map((e) => `${e.event_at.toISOString().slice(0, 16)}Z ${e.region}: ${e.name}`);
      await sendTelegram(lines.join('\n') || 'Calendar: (n/a)');
      return;
    }
    case '/memo': {
      const memo = getInstrumentMemos().find((m) => m.symbol.toLowerCase() === arg.toLowerCase());
      if (!memo) {
        await sendTelegram(`No memo on file for '${arg}'.`);
        return;
      }
      await sendTelegram(memo.body.slice(0, 3500));
      return;
    }
    case '/setup': {
      const { loadSetups, setupTradeable } = await import('../setupslib/loader.js');
      const path = await import('node:path');
      const setupsDir = path.resolve(process.cwd(), 'setups');
      const { setups } = loadSetups(setupsDir);
      if (!arg) {
        const lines = setups.map((s) => `${s.id}: ${s.symbol} ${s.setup_type} R/R ${s.risk_reward} (expires ${s.expiry})`);
        await sendTelegram(lines.join('\n') || 'No Setup Cards on file. No card, no trade.');
        return;
      }
      const card = setups.find((s) => s.id === arg);
      if (!card) {
        await sendTelegram(`No Setup Card '${arg}' on file.`);
        return;
      }
      const today = new Date().toISOString().slice(0, 10);
      const status = setupTradeable(card, today);
      await sendTelegram(
        `${card.id}: ${card.symbol} ${card.setup_type}\nEntry ${card.entry_low}-${card.entry_high} · Stop ${card.stop} · Target ${card.target} · R/R ${card.risk_reward}\nHolding window ${card.holding_window_days}d · Invalidation: ${card.invalidation_condition}\nTradeable: ${status.tradeable ? 'yes' : `no (${status.reason})`}`
      );
      return;
    }
    case '/report':
      await sendTelegram(await buildMorningReport(), { kind: 'morning_report_manual' });
      return;
    case '/mute': {
      // /mute 24h — breaker/malfunction exempt (spec §7.0)
      const m = arg.match(/^(\d+)h$/);
      const hours = m ? Number(m[1]) : 24;
      await setFlag('muted_until', String(Date.now() + hours * 3_600_000), `/mute ${hours}h`);
      await sendTelegram(`Muted for ${hours}h. Malfunction alerts are exempt.`);
      return;
    }
    case '/mark_broken': {
      const memo = getInstrumentMemos().find((m) => m.symbol.toLowerCase() === args[0]?.toLowerCase());
      if (!memo) {
        await sendTelegram(`Usage: /mark_broken <SYM>`);
        return;
      }
      const st = await getState(memo.symbol);
      const t = onMarkBroken(st);
      if (t.changed) {
        await setState(memo.symbol, st, t.next, t.reason_code, 'human /mark_broken', memo.version);
        await sendTelegram(
          `${memo.symbol} → THESIS_BROKEN. No accumulation until the memo version increments AND /confirm_review ${memo.symbol}.`
        );
      } else {
        await sendTelegram(`${memo.symbol} already ${st.state}.`);
      }
      return;
    }
    case '/confirm_review': {
      const memo = getInstrumentMemos().find((m) => m.symbol.toLowerCase() === args[0]?.toLowerCase());
      if (!memo) {
        await sendTelegram(`Usage: /confirm_review <SYM>`);
        return;
      }
      const st = await getState(memo.symbol);
      const incremented = st.memo_version !== null && st.memo_version !== memo.version;
      const t = onConfirmReview(st, incremented);
      if (t.changed) {
        await setState(memo.symbol, st, t.next, t.reason_code, `memo ${st.memo_version} → ${memo.version}`, memo.version);
        await sendTelegram(`${memo.symbol} review confirmed (memo v${memo.version}). State → NORMAL.`);
      } else {
        await sendTelegram(
          t.reason_code === 'MEMO_NOT_REVERSIONED'
            ? `${memo.symbol}: memo version has not incremented (still v${memo.version}). Re-version the memo first.`
            : `${memo.symbol}: not in THESIS_BROKEN (${st.state}).`
        );
      }
      return;
    }
    case '/reset_breach': {
      const memo = getInstrumentMemos().find((m) => m.symbol.toLowerCase() === args[0]?.toLowerCase());
      const reason = args.slice(1).join(' ');
      if (!memo || !reason) {
        await sendTelegram(`Usage: /reset_breach <SYM> <reason>`);
        return;
      }
      const st = await getState(memo.symbol);
      // triggers intact = no 🔴 (breaks) judgment in last 14 days
      const red = await query<{ n: string }>(
        `SELECT count(*) AS n FROM judgments WHERE memo_symbol=$1 AND thesis_impact='breaks' AND created_at > now() - interval '14 days'`,
        [memo.symbol]
      );
      const t = onResetBreach(st, Number(red.rows[0]?.n ?? 0) === 0);
      if (t.changed) {
        await setState(memo.symbol, st, t.next, t.reason_code, reason, memo.version);
        await sendTelegram(`${memo.symbol} breach reset (${reason}). State → NORMAL.`);
      } else {
        await sendTelegram(`${memo.symbol}: reset not allowed (${t.reason_code}).`);
      }
      return;
    }
    case '/reconcile': {
      // /reconcile <SYM1> <qty1> <SYM2> <qty2> ... — owner types what their
      // broker/demat actually shows (no broker read access exists — PH8).
      // ANY mismatch → UNRECONCILED + execution_lock (I3/I4).
      if (args.length === 0 || args.length % 2 !== 0) {
        await sendTelegram('Usage: /reconcile <SYM> <qty> [<SYM> <qty> ...] — list every symbol your broker shows, including zero-qty ones you expect to be flat.');
        return;
      }
      const { runReconciliation } = await import('../portfolio/reconcileService.js');
      const holdings: Array<{ symbol: string; qty: number }> = [];
      for (let i = 0; i < args.length; i += 2) {
        const qty = Number(args[i + 1]);
        if (Number.isNaN(qty)) {
          await sendTelegram(`Bad quantity for ${args[i]}: ${args[i + 1]}`);
          return;
        }
        holdings.push({ symbol: args[i].toUpperCase(), qty });
      }
      const result = await runReconciliation(holdings);
      if (result.clean) {
        await sendTelegram(`✅ Reconciliation clean. ${holdings.length} symbols matched. Execution lock cleared.`);
      } else {
        const lines = result.mismatches.map((m) => `${m.symbol}: derived ${m.derivedQty} vs actual ${m.actualQty} (diff ${m.diff > 0 ? '+' : ''}${m.diff})`);
        await sendTelegram(
          `🚨 UNRECONCILED. Execution lock engaged (I3/I4).\n${lines.join('\n')}\nResolve with a correcting entry, then re-run /reconcile.`
        );
      }
      return;
    }
    case '/halt':
      // I8: /halt kill switch persists restarts (DB flag)
      await setFlag('halted', 'true', '/halt');
      await sendTelegram('🛑 HALTED. All workers paused (reports, ingestion, judgments). /resume <note> to continue.');
      return;
    case '/resume': {
      if (!arg) {
        await sendTelegram('Resume requires a note: /resume <why>');
        return;
      }
      await setFlag('halted', 'false', `/resume: ${arg}`);
      await sendTelegram(`Resumed. Note logged: ${arg}`);
      return;
    }
    case '/unlock': {
      if (!arg) {
        await sendTelegram('Unlock requires a note: /unlock <why>');
        return;
      }
      await setFlag('execution_lock', 'false', `/unlock: ${arg}`);
      await sendTelegram(`Execution lock cleared with note. (No execution paths exist in OBSERVE — flag only.)`);
      return;
    }
    case '/reenable':
      await sendTelegram('Drawdown governor applies to the TRADE book from PH6. Nothing to re-enable in OBSERVE.');
      return;
    case '/ca': {
      // /ca add <SYM> <type> <ratio a:b> <ex_date YYYY-MM-DD>
      if (args[0] !== 'add' || args.length < 5) {
        await sendTelegram('Usage: /ca add <SYM> <split|bonus|dividend|rights|merger|demerger|spinoff|symbol_change> <ratio a:b|-> <ex-date YYYY-MM-DD>');
        return;
      }
      const [, sym, type, ratio, exDate] = args;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(exDate)) {
        await sendTelegram('Ex-date must be YYYY-MM-DD.');
        return;
      }
      await query(
        `INSERT INTO corporate_actions(symbol, ca_type, ratio, ex_date, details, applied)
         VALUES($1,$2,$3,$4,'{"source":"manual"}',false)`,
        [sym.toUpperCase(), type, ratio === '-' ? null : ratio, exDate]
      );
      await sendTelegram(`CA recorded: ${sym.toUpperCase()} ${type} ${ratio} ex ${exDate}. Applied on the nightly ca_scan.`);
      return;
    }
    case '/quote': {
      // /quote <UNLISTED> <price> — manual quote entry for unlisted names
      const [sym, priceStr] = args;
      const price = Number(priceStr);
      if (!sym || !Number.isFinite(price)) {
        await sendTelegram('Usage: /quote <SYMBOL> <price>');
        return;
      }
      await query(
        `INSERT INTO quotes(symbol, price, session_tag, quality_flag) VALUES($1,$2,'manual','ok')`,
        [sym.toUpperCase(), price]
      );
      await sendTelegram(`Quote stored: ${sym.toUpperCase()} = ${num(price, 2)}.`);
      return;
    }
    default: {
      // Plain ACTED/SKIPPED replies attach to the latest journal row (§7.0).
      // If that row is a live_signal alert (has a decision_record_id), ACTED
      // additionally creates a status='pending' transaction from the
      // decision_record's sizing (spec §6.3) — reconciliation promotes it.
      const actedMatch = text.match(/^acted\b\s*(\S+)?/i);
      const skippedMatch = text.match(/^skipped\b/i);
      if (actedMatch || skippedMatch) {
        const latest = await query<{
          id: number;
          decision_record_id: number | null;
          memo_symbol: string | null;
        }>(
          `SELECT id, decision_record_id, memo_symbol FROM journal
           WHERE kind IN ('instant','message','live_signal') ORDER BY sent_at DESC LIMIT 1`
        );
        const row = latest.rows[0];
        if (row) {
          await query(`UPDATE journal SET human_response=$1, responded_at=now() WHERE id=$2`, [text, row.id]);
        }
        if (actedMatch && row?.decision_record_id) {
          const dr = await query<{ proposal_json: { symbol: string; side: 'BUY' | 'SELL' }; sizing_trace: { qty: number } | null; strategy_id: string | null; forecast_id: number | null; memo_version: string | null }>(
            `SELECT proposal_json, sizing_trace, strategy_id, forecast_id, memo_version FROM decision_records WHERE id=$1`,
            [row.decision_record_id]
          );
          const d = dr.rows[0];
          const fillPrice = Number(actedMatch[1]);
          if (d && d.sizing_trace?.qty && !Number.isNaN(fillPrice)) {
            const { createPendingTransaction } = await import('../portfolio/ledger.js');
            const txnId = await createPendingTransaction({
              symbol: d.proposal_json.symbol,
              side: d.proposal_json.side,
              qty: d.sizing_trace.qty,
              price: fillPrice,
              strategyId: d.strategy_id,
              forecastId: d.forecast_id,
              memoVersion: d.memo_version,
              mode: 'LIVE_SIGNAL',
            });
            await query(`UPDATE decision_records SET approval='HUMAN_ACTED', outcome_ref=$2 WHERE id=$1`, [row.decision_record_id, String(txnId)]);
            await sendTelegram(`Logged. Pending transaction #${txnId} created — confirm with /reconcile once your broker shows it.`);
            return;
          }
        }
        if (skippedMatch && row?.decision_record_id) {
          await query(`UPDATE decision_records SET approval='HUMAN_SKIPPED' WHERE id=$1`, [row.decision_record_id]);
        }
        await sendTelegram('Logged.');
        return;
      }
      await sendTelegram('Unknown command. Try /status, /zones, /flows, /calendar, /memo <SYM>, /report.');
    }
  }
}

export function stopBot(): void {
  running = false;
}
