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
    case '/setup':
      await sendTelegram('No Setup Cards on file. TRADE book opens at PAPER (PH6) — out of scope in this sprint.');
      return;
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
    case '/reconcile':
      await sendTelegram('Reconciliation arrives with the PH4 ledger + broker read access. Nothing to reconcile in OBSERVE.');
      return;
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
      // Plain ACTED/SKIPPED replies attach to the latest journal row (§7.0)
      if (/^(acted|skipped)\b/i.test(text)) {
        await query(
          `UPDATE journal SET human_response=$1, responded_at=now()
           WHERE id=(SELECT id FROM journal WHERE kind IN ('instant','message') ORDER BY sent_at DESC LIMIT 1)`,
          [text]
        );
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
