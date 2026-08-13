// 3-tier news ingestion (spec §3.4): Google News RSS T1 (memo query sets),
// T2 (India market), T3 (global-transmission), plus direct publisher feeds.
// Banned sources refused; dedupe by canonical URL then title trigram > 0.85.
import { fetchText } from '../util/http.js';
import { parseRss } from '../util/rss.js';
import { canonicalUrl, isDuplicateTitle } from '../util/text.js';
import { isBannedSource, RUNGS } from '../deterministic/sources.js';
import { query } from '../db.js';
import { log } from '../log.js';
import type { Memo } from '../memoslib/loader.js';

export const T2_QUERIES = ['Sensex Nifty', 'FII selling India', 'SEBI circular', 'RBI'];
export const T3_QUERIES = [
  'Fed impact India',
  'China stimulus India',
  'crude oil India economy',
  'yen carry trade',
  'US tariff India',
];
export const ET_MARKETS_RSS =
  'https://economictimes.indiatimes.com/markets/stocks/rssfeeds/2146842.cms';

function gnewsUrl(q: string): string {
  return `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-IN&gl=IN&ceid=IN:en`;
}

export interface IngestStats {
  fetched: number;
  inserted: number;
  dupes: number;
  banned: number;
}

async function ingestFeed(
  url: string,
  sourceName: string,
  rung: number,
  tags: string[],
  stats: IngestStats
): Promise<void> {
  let xml: string;
  try {
    xml = await fetchText(url, { headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64)' } });
  } catch (e) {
    log.warn('news', `${sourceName}: ${(e as Error).message}`);
    return;
  }
  const items = parseRss(xml);
  stats.fetched += items.length;
  // recent titles for trigram dedupe (48h window)
  const recent = await query<{ title: string }>(
    `SELECT title FROM items WHERE ingested_at > now() - interval '48 hours'`
  );
  const recentTitles = recent.rows.map((r) => r.title);
  for (const item of items.slice(0, 30)) {
    const url_ = canonicalUrl(item.link);
    if (isBannedSource(url_) || isBannedSource(item.title)) {
      stats.banned++;
      continue;
    }
    if (isDuplicateTitle(item.title, recentTitles)) {
      stats.dupes++;
      continue;
    }
    const res = await query(
      `INSERT INTO items(source_rung, source_name, url, title, body_excerpt, tags, published_at)
       VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(url) DO NOTHING`,
      [rung, sourceName, url_, item.title, item.description, tags, item.pubDate]
    );
    if (res.rowCount) {
      stats.inserted++;
      recentTitles.push(item.title);
    } else {
      stats.dupes++;
    }
  }
}

export async function ingestNews(memos: Memo[]): Promise<IngestStats> {
  const stats: IngestStats = { fetched: 0, inserted: 0, dupes: 0, banned: 0 };
  for (const memo of memos.filter((m) => !m.isMarket)) {
    for (const q of memo.newsQueries) {
      await ingestFeed(gnewsUrl(q), `gnews:T1:${memo.symbol}`, RUNGS.GOOGLE_NEWS, ['T1', memo.symbol], stats);
    }
  }
  for (const q of T2_QUERIES) await ingestFeed(gnewsUrl(q), 'gnews:T2', RUNGS.GOOGLE_NEWS, ['T2'], stats);
  for (const q of T3_QUERIES) await ingestFeed(gnewsUrl(q), 'gnews:T3', RUNGS.GOOGLE_NEWS, ['T3'], stats);
  await ingestFeed(ET_MARKETS_RSS, 'et_markets', RUNGS.ET_MARKETS_RSS, ['T2', 'publisher'], stats);
  log.info('news', `fetched=${stats.fetched} inserted=${stats.inserted} dupes=${stats.dupes} banned=${stats.banned}`);
  return stats;
}
