// Yahoo v8 chart quotes (spec §3.2). NEVER fabricate a missing datapoint —
// failures return null and render "(n/a)" downstream.
import { fetchJson } from '../util/http.js';
import { query } from '../db.js';
import { log } from '../log.js';
import { inMarketSession } from '../util/time.js';
import { checkQuoteSanity } from '../deterministic/quality.js';

export interface Quote {
  symbol: string;
  price: number;
  change_pct: number | null;
}

export const UNIVERSE = {
  us: ['^GSPC', '^IXIC', '^DJI', '^TNX', '^VIX', 'DX-Y.NYB'],
  asia: ['^N225', '^KS11', '^HSI', '000001.SS', '^STI'],
  eu: ['^FTSE', '^GDAXI', '^STOXX50E'],
  cmdtyFx: ['BZ=F', 'GC=F', 'INR=X', 'JPY=X', 'BTC-USD'],
  india: ['^NSEI', '^NSEBANK', '^CNXAUTO'],
};

interface YahooChart {
  chart: {
    result?: Array<{
      meta: { regularMarketPrice?: number; chartPreviousClose?: number; previousClose?: number };
    }>;
    error?: unknown;
  };
}

export async function fetchQuote(symbol: string): Promise<Quote | null> {
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1d`;
    const data = await fetchJson<YahooChart>(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36' },
    });
    const meta = data.chart.result?.[0]?.meta;
    if (!meta?.regularMarketPrice) return null;
    const prev = meta.chartPreviousClose ?? meta.previousClose;
    const change_pct = prev ? ((meta.regularMarketPrice - prev) / prev) * 100 : null;
    return { symbol, price: meta.regularMarketPrice, change_pct };
  } catch (e) {
    log.warn('quotes', `${symbol}: ${(e as Error).message}`);
    return null;
  }
}

export async function fetchAndStoreQuotes(symbols: string[], sessionTag: string): Promise<Map<string, Quote>> {
  const out = new Map<string, Quote>();
  for (const sym of symbols) {
    const q = await fetchQuote(sym);
    if (!q) {
      await query(
        `INSERT INTO quotes(symbol, price, change_pct, session_tag, quality_flag) VALUES($1,NULL,NULL,$2,'missing')`,
        [sym, sessionTag]
      );
      continue;
    }
    // corruption check vs previous stored quote (spec §6.4)
    const prev = await query<{ price: string }>(
      `SELECT price FROM quotes WHERE symbol=$1 AND quality_flag='ok' AND price IS NOT NULL ORDER BY captured_at DESC LIMIT 1`,
      [sym]
    );
    const prevPrice = prev.rows[0] ? Number(prev.rows[0].price) : null;
    const hasCa = await query(
      `SELECT 1 FROM corporate_actions WHERE symbol=$1 AND applied=false`,
      [sym.replace('.NS', '')]
    ).then((r) => (r.rowCount ?? 0) > 0).catch(() => false);
    const sanity = checkQuoteSanity(q.price, inMarketSession() ? prevPrice : null, hasCa);
    const flag = sanity.corrupted ? 'conflicting' : 'ok';
    if (sanity.corrupted) log.warn('quotes', `${sym} corrupted: ${sanity.reason}`);
    await query(
      `INSERT INTO quotes(symbol, price, change_pct, session_tag, quality_flag) VALUES($1,$2,$3,$4,$5)`,
      [sym, q.price, q.change_pct, sessionTag, flag]
    );
    if (!sanity.corrupted) out.set(sym, q);
  }
  return out;
}

export async function latestQuote(symbol: string): Promise<{ price: number; change_pct: number | null; captured_at: Date } | null> {
  const r = await query<{ price: string; change_pct: string | null; captured_at: Date }>(
    `SELECT price, change_pct, captured_at FROM quotes
     WHERE symbol=$1 AND quality_flag='ok' AND price IS NOT NULL
     ORDER BY captured_at DESC LIMIT 1`,
    [symbol]
  );
  const row = r.rows[0];
  if (!row) return null;
  return { price: Number(row.price), change_pct: row.change_pct === null ? null : Number(row.change_pct), captured_at: row.captured_at };
}

/** Last n daily closes (oldest first) for regime windows. */
export async function recentCloses(symbol: string, n: number): Promise<number[]> {
  const r = await query<{ price: string }>(
    `SELECT DISTINCT ON (captured_at::date) price
     FROM quotes WHERE symbol=$1 AND quality_flag='ok' AND price IS NOT NULL
     ORDER BY captured_at::date DESC, captured_at DESC LIMIT $2`,
    [symbol, n]
  );
  return r.rows.map((row) => Number(row.price)).reverse();
}
