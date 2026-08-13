// Historical price series for backtesting (spec §8.6). Same Yahoo v8 chart
// endpoint the spec already sanctions for market data (§3.2), requesting a
// longer range instead of range=1d. Uses Yahoo's adjclose (split/dividend
// adjusted) so PH5 can run a real ≥3yr replay immediately rather than
// waiting years for ARJUNA's own `quotes` table to accumulate history —
// see DECISIONS.md. NEVER fabricate: a failed/empty fetch returns [].
import { fetchJson } from '../util/http.js';
import { log } from '../log.js';

export interface HistoricalPoint {
  date: string; // YYYY-MM-DD
  close: number; // adjusted close
  volume: number | null;
}

interface YahooChartHistory {
  chart: {
    result?: Array<{
      timestamp?: number[];
      indicators: {
        quote?: Array<{ volume?: Array<number | null> }>;
        adjclose?: Array<{ adjclose?: Array<number | null> }>;
      };
    }>;
    error?: unknown;
  };
}

/** range: Yahoo range strings, e.g. '5y', '3y', '10y', 'max'. */
export async function fetchHistoricalSeries(symbol: string, range = '5y'): Promise<HistoricalPoint[]> {
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=${range}`;
    const data = await fetchJson<YahooChartHistory>(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36' },
    });
    const result = data.chart.result?.[0];
    if (!result?.timestamp) return [];
    const adjcloses = result.indicators.adjclose?.[0]?.adjclose ?? [];
    const volumes = result.indicators.quote?.[0]?.volume ?? [];
    const out: HistoricalPoint[] = [];
    for (let i = 0; i < result.timestamp.length; i++) {
      const close = adjcloses[i];
      if (close === null || close === undefined) continue;
      const date = new Date(result.timestamp[i] * 1000).toISOString().slice(0, 10);
      out.push({ date, close, volume: volumes[i] ?? null });
    }
    return out;
  } catch (e) {
    log.warn('historical', `${symbol}: ${(e as Error).message}`);
    return [];
  }
}

/** Yahoo's Nifty 50 TRI proxy is not directly available via the chart API;
 * ^NSEI (price return) is used as the benchmark series with a documented
 * caveat (see DECISIONS.md) — TRI would run ~1-2%/yr ahead of price return
 * from dividends, so a strategy verdict of YES against ^NSEI is a stronger
 * claim than against true TRI, and a NO is not weakened by the substitution. */
export async function fetchBenchmarkSeries(range = '5y'): Promise<HistoricalPoint[]> {
  return fetchHistoricalSeries('^NSEI', range);
}
