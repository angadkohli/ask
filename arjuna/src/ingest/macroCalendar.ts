// Macro calendar (spec §3.6): tradingeconomics scrape, importance≥2,
// US/IN/CN/JP/EU/GB, 7-day window, nightly refresh.
import { fetchText } from '../util/http.js';
import { query } from '../db.js';
import { log } from '../log.js';

const REGIONS = ['united states', 'india', 'china', 'japan', 'euro area', 'united kingdom'];

export async function ingestMacroCalendar(): Promise<{ inserted: number }> {
  let inserted = 0;
  try {
    const html = await fetchText('https://tradingeconomics.com/calendar', {
      headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36' },
    });
    // TE rows carry data-* attributes; parse conservatively
    const rows = html.match(/<tr[^>]*data-url[\s\S]*?<\/tr>/gi) ?? [];
    for (const row of rows.slice(0, 300)) {
      const country = row.match(/data-country="([^"]+)"/i)?.[1]?.toLowerCase() ?? '';
      if (!REGIONS.includes(country)) continue;
      const importance = Number(row.match(/data-importance="(\d)"/i)?.[1] ?? '1');
      if (importance < 2) continue;
      const name = row.match(/data-event="([^"]+)"/i)?.[1] ?? '';
      const dateStr = row.match(/data-datetime-utc="([^"]+)"/i)?.[1] ?? row.match(/data-date="([^"]+)"/i)?.[1] ?? '';
      if (!name || !dateStr) continue;
      const eventAt = new Date(dateStr);
      if (Number.isNaN(eventAt.getTime())) continue;
      const inWindow = eventAt.getTime() - Date.now() < 7 * 86_400_000 && eventAt.getTime() > Date.now() - 86_400_000;
      if (!inWindow) continue;
      const dupe = await query(`SELECT 1 FROM events_calendar WHERE name=$1 AND event_at=$2`, [name, eventAt]);
      if (dupe.rowCount) continue;
      await query(
        `INSERT INTO events_calendar(event_at, name, importance, region, source) VALUES($1,$2,$3,$4,'tradingeconomics')`,
        [eventAt, name, importance, country]
      );
      inserted++;
    }
  } catch (e) {
    log.warn('macro', (e as Error).message);
  }
  log.info('macro', `inserted=${inserted}`);
  return { inserted };
}

export async function next48hEvents(): Promise<string[]> {
  const r = await query<{ event_at: Date; name: string; region: string }>(
    `SELECT event_at, name, region FROM events_calendar
     WHERE event_at BETWEEN now() AND now() + interval '48 hours'
     ORDER BY event_at LIMIT 12`
  );
  return r.rows.map((e) => `${e.event_at.toISOString().slice(0, 16)}Z ${e.region}: ${e.name}`);
}

/** fomc_week / boj_week flags for regime computation. */
export async function calendarRegimeFlags(): Promise<{ fomcWeek: boolean; bojWeek: boolean }> {
  const r = await query<{ name: string }>(
    `SELECT name FROM events_calendar WHERE event_at BETWEEN now() - interval '1 day' AND now() + interval '6 days'`
  );
  const names = r.rows.map((x) => x.name.toLowerCase());
  return {
    fomcWeek: names.some((n) => /fomc|fed interest rate|fed press conference/.test(n)),
    bojWeek: names.some((n) => /boj|bank of japan/.test(n)),
  };
}
