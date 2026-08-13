// Evening Digest (spec §7.2) — 21:00 IST.
import { query } from '../db.js';
import { latestQuote } from '../ingest/marketData.js';
import { getInstrumentMemos } from '../memoService.js';
import { getState } from '../stateEngine.js';
import { nearestZone } from '../deterministic/zones.js';
import { num, pct } from '../util/text.js';
import { istDayLabel } from '../util/time.js';

export async function buildEveningDigest(): Promise<string> {
  const lines: string[] = [`🌙 ARJUNA DIGEST — ${istDayLabel()}`];

  const nifty = await latestQuote('^NSEI');
  const bank = await latestQuote('^NSEBANK');
  lines.push(`India close: Nifty ${nifty ? `${num(nifty.price)} (${pct(nifty.change_pct ?? NaN)})` : '(n/a)'} · BankNifty ${bank ? pct(bank.change_pct ?? NaN) : '(n/a)'}`);

  const memos = getInstrumentMemos();
  const sectors = [...new Set(memos.map((m) => m.sector_index).filter(Boolean))];
  for (const s of sectors) {
    const sq = await latestQuote(s);
    lines.push(`Sector ${s}: ${sq ? pct(sq.change_pct ?? NaN) : '(n/a)'}`);
  }

  const fii = await query<{ trade_date: string; fii_net_cr: string; dii_net_cr: string }>(
    `SELECT trade_date::text, fii_net_cr, dii_net_cr FROM fii_dii ORDER BY trade_date DESC LIMIT 1`
  );
  lines.push(
    fii.rows[0]
      ? `Flows (${fii.rows[0].trade_date}): FII ₹${num(Number(fii.rows[0].fii_net_cr))} Cr · DII ₹${num(Number(fii.rows[0].dii_net_cr))} Cr`
      : `Flows: (n/a)`
  );

  for (const m of memos) {
    const quote = await latestQuote(m.exchange_symbol);
    if (!quote) {
      lines.push(`${m.symbol}: (n/a)`);
      continue;
    }
    const nz = nearestZone(quote.price, m.zones);
    const st = await getState(m.symbol);
    lines.push(
      `${m.symbol} ${num(quote.price, 2)} — ${Math.abs(nz.distPct).toFixed(1)}% ${nz.distPct >= 0 ? 'above' : 'below'} ${nz.zone} zone · ${st.state}${st.substate ? '/' + st.substate : ''}`
    );
  }

  const mediums = await query<{ memo_symbol: string; one_line: string; event: { source_rung?: number } }>(
    `SELECT memo_symbol, one_line, event FROM judgments
     WHERE relevance='medium' AND created_at > now() - interval '24 hours'
     ORDER BY created_at DESC LIMIT 5`
  );
  if (mediums.rowCount) {
    lines.push(`Judgments (medium):`);
    for (const j of mediums.rows) {
      lines.push(`· [${j.memo_symbol} r${j.event?.source_rung ?? '?'}] ${j.one_line}`);
    }
  }

  const tomorrow = await query<{ name: string; region: string }>(
    `SELECT name, region FROM events_calendar
     WHERE event_at::date = ((now() AT TIME ZONE 'Asia/Kolkata')::date + 1)
     ORDER BY importance DESC LIMIT 4`
  );
  lines.push(`Tomorrow: ${tomorrow.rows.map((e) => `${e.region}:${e.name}`).join(' · ') || '—'}`);

  const sp = await latestQuote('^GSPC');
  lines.push(`US open pulse: S&P ${sp ? pct(sp.change_pct ?? NaN) : '(n/a)'}`);

  const overflow = await query<{ content: string }>(
    `SELECT content FROM journal WHERE kind='overflow' AND sent_at::date = (now() AT TIME ZONE 'Asia/Kolkata')::date ORDER BY sent_at LIMIT 5`
  );
  if (overflow.rowCount) {
    lines.push(`Overflow (alert cap reached earlier):`);
    for (const o of overflow.rows) lines.push(`· ${o.content.split('\n')[0].slice(0, 120)}`);
  }
  return lines.join('\n');
}
