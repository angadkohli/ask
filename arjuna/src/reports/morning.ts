// Morning Report (spec §7.1) — 07:45 IST, ≤15 lines, exact shape. Missing
// feed → "(n/a)". Never invent.
import { latestQuote } from '../ingest/marketData.js';
import { fetchGiftNifty } from '../ingest/giftNifty.js';
import { activeRegimeTags } from '../intelligence/regimeService.js';
import { getInstrumentMemos } from '../memoService.js';
import { getState } from '../stateEngine.js';
import { nearestZone } from '../deterministic/zones.js';
import { query } from '../db.js';
import { istDayLabel } from '../util/time.js';
import { num, pct } from '../util/text.js';
import { env } from '../env.js';

async function q(sym: string): Promise<{ price: number; change_pct: number | null } | null> {
  return latestQuote(sym);
}

function fmt(v: { price: number; change_pct: number | null } | null, mode: 'pct' | 'level' | 'both' = 'pct', digits = 1): string {
  if (!v) return '(n/a)';
  if (mode === 'pct') return pct(v.change_pct ?? NaN, digits);
  if (mode === 'level') return num(v.price, digits);
  return `${num(v.price, digits)} (${pct(v.change_pct ?? NaN, digits)})`;
}

export async function buildMorningReport(): Promise<string> {
  const [gspc, ixic, tnx, vix, dxy] = await Promise.all([q('^GSPC'), q('^IXIC'), q('^TNX'), q('^VIX'), q('DX-Y.NYB')]);
  const [n225, hsi, sh, ks11, sti] = await Promise.all([q('^N225'), q('^HSI'), q('000001.SS'), q('^KS11'), q('^STI')]);
  const [inr, brent, gold, jpy] = await Promise.all([q('INR=X'), q('BZ=F'), q('GC=F'), q('JPY=X')]);
  const gift = await fetchGiftNifty();
  const nifty = await q('^NSEI');

  const tnxLine = tnx ? `${tnx.price.toFixed(2)}% (${tnx.change_pct === null ? 'n/a' : (tnx.change_pct >= 0 ? '+' : '') + (tnx.price * (tnx.change_pct / 100) * 100).toFixed(0) + 'bp'})` : '(n/a)';

  let giftLine = '(GIFT n/a)';
  if (gift && nifty) {
    const gapPct = ((gift.level - nifty.price) / nifty.price) * 100;
    const opening = gapPct > 0.25 ? 'gap-up' : gapPct < -0.25 ? 'soft' : 'flat';
    giftLine = `${num(gift.level)} (${pct(gapPct)}) → ${opening} open likely`;
  } else if (gift) {
    giftLine = `${num(gift.level)} ((n/a)) → (n/a)`;
  }

  const regimes = await activeRegimeTags();

  const govt = await query<{ title: string }>(
    `SELECT title FROM items WHERE 'GOVT' = ANY(tags) AND ingested_at > now() - interval '24 hours' ORDER BY source_rung, ingested_at DESC LIMIT 1`
  );

  const todayEvents = await query<{ name: string }>(
    `SELECT name FROM events_calendar WHERE event_at::date = (now() AT TIME ZONE 'Asia/Kolkata')::date AND region IN ('india') ORDER BY importance DESC LIMIT 3`
  );
  const tonightEvents = await query<{ name: string }>(
    `SELECT name FROM events_calendar WHERE event_at BETWEEN now() AND now() + interval '18 hours' AND region IN ('united states') ORDER BY importance DESC LIMIT 3`
  );

  const memos = getInstrumentMemos();
  const watchParts: string[] = [];
  for (const m of memos) {
    const quote = await q(m.exchange_symbol);
    if (!quote) {
      watchParts.push(`${m.symbol} (n/a)`);
      continue;
    }
    const nz = nearestZone(quote.price, m.zones);
    const st = await getState(m.symbol);
    watchParts.push(
      `${m.symbol} ${num(quote.price, 0)} — ${Math.abs(nz.distPct).toFixed(1)}% ${nz.distPct >= 0 ? 'above' : 'below'} ${nz.zone} · ${st.state}${st.substate ? '/' + st.substate : ''}`
    );
  }

  // Line of the day: deterministic default — "Do nothing." unless a state
  // is non-NORMAL or a memo is inside an action zone.
  let lineOfDay = 'Do nothing. No memo is in an action zone and no thesis is challenged.';
  for (const m of memos) {
    const quote = await q(m.exchange_symbol);
    const st = await getState(m.symbol);
    if (st.state !== 'NORMAL') {
      lineOfDay = `${m.symbol} is ${st.state} — review before anything else.`;
      break;
    }
    if (quote && quote.price < m.zones.accumulate_below) {
      lineOfDay = `${m.symbol} sits in its accumulate zone — re-read the memo, check regimes, then decide.`;
      break;
    }
  }

  const modeHeader = env.MODE_DEFAULT === 'OBSERVE' ? '🕶 OBSERVE · ' : '';
  const lines = [
    `☀️ ARJUNA MORNING — ${modeHeader}${istDayLabel()}`,
    `US o/n: S&P ${fmt(gspc)} · Nasdaq ${fmt(ixic)} · 10Y ${tnxLine} · VIX ${vix ? vix.price.toFixed(1) : '(n/a)'} · DXY ${dxy ? dxy.price.toFixed(1) : '(n/a)'}`,
    `Asia: Nikkei ${fmt(n225)} · HSI ${fmt(hsi)} · SHComp ${fmt(sh)} · KOSPI ${fmt(ks11)} · STI ${fmt(sti)}`,
    `GIFT Nifty: ${giftLine}`,
    `FX/Cmdty: USDINR ${inr ? inr.price.toFixed(2) : '(n/a)'} · Brent $${brent ? brent.price.toFixed(1) : '(n/a)'} (${brent ? pct(brent.change_pct ?? NaN) : 'n/a'}) · Gold $${gold ? num(gold.price, 0) : '(n/a)'} · USDJPY ${jpy ? jpy.price.toFixed(1) : '(n/a)'}`,
    `Regimes: ${regimes.length ? `[${regimes.join(', ')}]` : 'none'}`,
    `Govt/Policy: ${govt.rows[0]?.title?.slice(0, 100) ?? '—'}`,
    `Today: ${todayEvents.rows.map((e) => e.name).join(' · ') || '—'} · Tonight: ${tonightEvents.rows.map((e) => e.name).join(' · ') || '—'}`,
    `Watchlist: ${watchParts.join(' · ') || '(n/a)'}`,
    `Line of the day: ${lineOfDay}`,
  ];
  return lines.join('\n');
}
