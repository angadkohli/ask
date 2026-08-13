// NSE endpoints share a cookie-priming regime (spec §3.3, §3.6): a GET to
// the homepage with realistic headers first, then API calls with the cookie.
// 429 → 10-min backoff; blocked >24h → suggest disabling the scraper (§2.3).
import { fetchText, RateLimitError } from '../util/http.js';
import { env } from '../env.js';
import { log } from '../log.js';
import { getFlag, setFlag } from '../db.js';

const NSE_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'en-IN,en;q=0.9',
  Referer: 'https://www.nseindia.com/',
};

let cookie = '';
let cookiePrimedAt = 0;

async function primeCookie(): Promise<void> {
  if (Date.now() - cookiePrimedAt < 10 * 60_000 && cookie) return;
  const res = await fetch('https://www.nseindia.com/', { headers: NSE_HEADERS });
  const setCookies = res.headers.getSetCookie?.() ?? [];
  cookie = setCookies.map((c) => c.split(';')[0]).join('; ');
  cookiePrimedAt = Date.now();
  await res.text().catch(() => '');
}

async function backoffActive(): Promise<boolean> {
  const until = await getFlag('nse_backoff_until');
  return !!until && Date.now() < Number(until);
}

async function noteRateLimit(): Promise<void> {
  await setFlag('nse_backoff_until', String(Date.now() + 10 * 60_000), 'NSE 429 backoff');
  const firstBlocked = await getFlag('nse_first_blocked_at');
  if (!firstBlocked) await setFlag('nse_first_blocked_at', String(Date.now()));
  else if (Date.now() - Number(firstBlocked) > 24 * 3_600_000) {
    log.warn('nse', 'blocked >24h — consider NSE_SCRAPE_ENABLED=false');
    await setFlag('nse_suggest_disable', 'true', 'blocked >24h');
  }
}

export async function nseGet(url: string): Promise<string | null> {
  if (!env.NSE_SCRAPE_ENABLED) return null;
  if (await backoffActive()) return null;
  try {
    await primeCookie();
    const text = await fetchText(url, { headers: { ...NSE_HEADERS, Cookie: cookie } });
    await setFlag('nse_first_blocked_at', '');
    return text;
  } catch (e) {
    if (e instanceof RateLimitError) {
      await noteRateLimit();
      return null;
    }
    log.warn('nse', `${url.slice(0, 60)}: ${(e as Error).message}`);
    return null;
  }
}

export interface NseFiling {
  symbol: string;
  desc: string;
  attchmntText: string;
  an_dt: string;
  attchmntFile: string;
}

/** Corporate announcements per memo symbol (spec §3.3). */
export async function fetchFilings(nseSymbol: string): Promise<NseFiling[]> {
  const url = `https://www.nseindia.com/api/corporate-announcements?index=equities&symbol=${encodeURIComponent(nseSymbol)}`;
  const text = await nseGet(url);
  if (!text) return [];
  try {
    const arr = JSON.parse(text) as Array<Record<string, string>>;
    return arr.map((r) => ({
      symbol: r.symbol ?? nseSymbol,
      desc: r.desc ?? '',
      attchmntText: r.attchmntText ?? r.sm_name ?? '',
      an_dt: r.an_dt ?? '',
      attchmntFile: r.attchmntFile ?? '',
    }));
  } catch {
    return [];
  }
}

export interface FiiDii {
  fii_net_cr: number;
  dii_net_cr: number;
  date: string;
}

/** FII/DII provisional flows: NSE API, fallback moneycontrol scrape (§3.6). */
export async function fetchFiiDii(): Promise<FiiDii | null> {
  const text = await nseGet('https://www.nseindia.com/api/fiidiiTradeReact');
  if (text) {
    try {
      const arr = JSON.parse(text) as Array<Record<string, string>>;
      const fii = arr.find((r) => /FII|FPI/i.test(r.category ?? ''));
      const dii = arr.find((r) => /DII/i.test(r.category ?? ''));
      if (fii && dii) {
        return {
          fii_net_cr: Number(String(fii.netValue).replace(/,/g, '')),
          dii_net_cr: Number(String(dii.netValue).replace(/,/g, '')),
          date: fii.date ?? '',
        };
      }
    } catch {
      /* fall through */
    }
  }
  try {
    const html = await fetchText('https://www.moneycontrol.com/stocks/marketstats/fii_dii_activity/index.php', {
      headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36' },
    });
    const rows = html.match(/<tr[\s\S]*?<\/tr>/gi) ?? [];
    for (const row of rows.slice(0, 8)) {
      const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) =>
        m[1].replace(/<[^>]+>/g, '').replace(/,/g, '').trim()
      );
      if (cells.length >= 7 && /\d/.test(cells[3] ?? '') && /\d/.test(cells[6] ?? '')) {
        const fii = Number(cells[3]);
        const dii = Number(cells[6]);
        if (Number.isFinite(fii) && Number.isFinite(dii)) {
          return { fii_net_cr: fii, dii_net_cr: dii, date: cells[0] ?? '' };
        }
      }
    }
  } catch (e) {
    log.warn('fiidii', (e as Error).message);
  }
  return null;
}

/** NSE pre-open level for gap note (spec §3.1 preopen worker). */
export async function fetchPreOpen(): Promise<number | null> {
  const text = await nseGet('https://www.nseindia.com/api/market-data-pre-open?key=NIFTY');
  if (!text) return null;
  try {
    const data = JSON.parse(text) as { data?: Array<{ metadata?: { lastPrice?: number } }> };
    // NIFTY pre-open indicative level = weighted from constituents; use index endpoint value if present
    const first = data.data?.[0]?.metadata?.lastPrice;
    return typeof first === 'number' ? first : null;
  } catch {
    return null;
  }
}
