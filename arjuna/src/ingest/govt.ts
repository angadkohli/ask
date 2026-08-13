// Govt/regulatory feeds (spec §3.5): PIB all-ministries RSS filtered to the
// six ministries, RBI press RSS, SEBI press listing scrape.
import { fetchText } from '../util/http.js';
import { parseRss } from '../util/rss.js';
import { canonicalUrl } from '../util/text.js';
import { RUNGS } from '../deterministic/sources.js';
import { query } from '../db.js';
import { log } from '../log.js';

const PIB_RSS = 'https://pib.gov.in/RssMain.aspx?ModId=6&Lang=1&Regid=3';
const RBI_RSS = 'https://rbi.org.in/pressreleases_rss.xml';
const SEBI_PRESS = 'https://www.sebi.gov.in/media-and-notifications/press-releases';

const PIB_MINISTRY_FILTER =
  /finance|commerce|heavy industr|road transport|power|corporate affairs/i;

async function insertItem(
  sourceName: string,
  rung: number,
  url: string,
  title: string,
  excerpt: string,
  tags: string[],
  publishedAt: Date | null
): Promise<number> {
  const res = await query(
    `INSERT INTO items(source_rung, source_name, url, title, body_excerpt, tags, published_at)
     VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(url) DO NOTHING`,
    [rung, sourceName, canonicalUrl(url), title, excerpt, tags, publishedAt]
  );
  return res.rowCount ?? 0;
}

export async function ingestGovtFeeds(): Promise<{ inserted: number }> {
  let inserted = 0;
  try {
    const xml = await fetchText(PIB_RSS, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    for (const item of parseRss(xml).slice(0, 50)) {
      if (!PIB_MINISTRY_FILTER.test(`${item.title} ${item.description}`)) continue;
      inserted += await insertItem('pib', RUNGS.GOVT, item.link, item.title, item.description, ['GOVT'], item.pubDate);
    }
  } catch (e) {
    log.warn('govt', `PIB: ${(e as Error).message}`);
  }
  try {
    const xml = await fetchText(RBI_RSS, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    for (const item of parseRss(xml).slice(0, 30)) {
      inserted += await insertItem('rbi', RUNGS.RBI_SEBI, item.link, item.title, item.description, ['GOVT', 'RBI'], item.pubDate);
    }
  } catch (e) {
    log.warn('govt', `RBI: ${(e as Error).message}`);
  }
  try {
    const html = await fetchText(SEBI_PRESS, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    const links = [...html.matchAll(/<a[^>]+href="(\/media-and-notifications\/press-releases\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)];
    for (const [, href, text] of links.slice(0, 20)) {
      const title = text.replace(/<[^>]+>/g, '').trim();
      if (title.length < 10) continue;
      inserted += await insertItem('sebi', RUNGS.RBI_SEBI, `https://www.sebi.gov.in${href}`, title, '', ['GOVT', 'SEBI'], null);
    }
  } catch (e) {
    log.warn('govt', `SEBI: ${(e as Error).message}`);
  }
  log.info('govt', `inserted=${inserted}`);
  return { inserted };
}
