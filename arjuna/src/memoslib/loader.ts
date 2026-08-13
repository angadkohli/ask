// Memo contract loader (spec §10.1). Parses the fenced front-matter block
// plus named free sections. Invalid memo → excluded + system note (caller).
import fs from 'node:fs';
import path from 'node:path';
import type { MemoZones } from '../deterministic/zones.js';

export interface Memo {
  symbol: string;
  version: string;
  exchange_symbol: string;
  status: string;
  zones: MemoZones;
  max_position_pct: number;
  sector_index: string;
  results_months: string[];
  /** raw markdown body (sections) */
  body: string;
  newsQueries: string[];
  /** standing contrarian paragraph — re-shown on every buy alert */
  contrarian: string | null;
  file: string;
  /** true for _MARKET.md — no zones */
  isMarket: boolean;
}

const REQUIRED_KEYS = [
  'symbol',
  'version',
  'exchange_symbol',
  'status',
  'accumulate_below',
  'strong_buy_below',
  'trim_above',
  'thesis_break_below',
  'max_position_pct',
  'sector_index',
  'results_months',
];

export function parseFrontMatter(md: string): Record<string, string> | null {
  const m = md.match(/```\n?([\s\S]*?)```/);
  if (!m) return null;
  const out: Record<string, string> = {};
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([a-z_]+):\s*(.+?)(\s+#.*)?$/);
    if (kv) out[kv[1]] = kv[2].trim();
  }
  return out;
}

export function parseMemo(md: string, file: string): Memo | { error: string } {
  const isMarket = path.basename(file).startsWith('_MARKET');
  if (isMarket) {
    return {
      symbol: '_MARKET',
      version: '1',
      exchange_symbol: '',
      status: 'STANDING',
      zones: { accumulate_below: 0, strong_buy_below: 0, trim_above: Infinity, thesis_break_below: 0 },
      max_position_pct: 0,
      sector_index: '',
      results_months: [],
      body: md,
      newsQueries: [],
      contrarian: null,
      file,
      isMarket: true,
    };
  }
  const fm = parseFrontMatter(md);
  if (!fm) return { error: 'no front-matter block' };
  const missing = REQUIRED_KEYS.filter((k) => !(k in fm));
  if (missing.length) return { error: `missing keys: ${missing.join(', ')}` };
  const numKeys = ['accumulate_below', 'strong_buy_below', 'trim_above', 'thesis_break_below', 'max_position_pct'];
  for (const k of numKeys) {
    if (Number.isNaN(Number(fm[k]))) return { error: `non-numeric ${k}: ${fm[k]}` };
  }
  const zones: MemoZones = {
    accumulate_below: Number(fm.accumulate_below),
    strong_buy_below: Number(fm.strong_buy_below),
    trim_above: Number(fm.trim_above),
    thesis_break_below: Number(fm.thesis_break_below),
  };
  if (!(zones.thesis_break_below < zones.strong_buy_below && zones.strong_buy_below < zones.accumulate_below && zones.accumulate_below < zones.trim_above)) {
    return { error: 'zone ordering invalid (need thesis_break < strong_buy < accumulate < trim)' };
  }
  // NEWS QUERY SET: quoted strings in that section
  const nqSection = md.match(/#+\s*\d*\.?\s*NEWS QUERY SET[\s\S]*?(?=\n#+\s|\s*$)/i);
  const newsQueries = nqSection ? [...nqSection[0].matchAll(/"([^"]+)"/g)].map((m) => m[1]) : [];
  const contrarianSection = md.match(/#+\s*\d*\.?\s*(?:WHAT WOULD MAKE US WRONG|STANDING CONTRARIAN)[^\n]*\n([\s\S]*?)(?=\n#+\s|\s*$)/i);
  return {
    symbol: fm.symbol,
    version: fm.version,
    exchange_symbol: fm.exchange_symbol,
    status: fm.status,
    zones,
    max_position_pct: Number(fm.max_position_pct),
    sector_index: fm.sector_index,
    results_months: fm.results_months.replace(/[\[\]]/g, '').split(',').map((s) => s.trim()).filter(Boolean),
    body: md,
    newsQueries,
    contrarian: contrarianSection ? contrarianSection[1].trim() : null,
    file,
    isMarket: false,
  };
}

export interface MemoLoadResult {
  memos: Memo[];
  errors: Array<{ file: string; error: string }>;
}

export function loadMemos(dir: string): MemoLoadResult {
  const memos: Memo[] = [];
  const errors: Array<{ file: string; error: string }> = [];
  if (!fs.existsSync(dir)) return { memos, errors: [{ file: dir, error: 'memos dir missing' }] };
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort()) {
    const full = path.join(dir, f);
    const parsed = parseMemo(fs.readFileSync(full, 'utf8'), full);
    if ('error' in parsed) errors.push({ file: f, error: parsed.error });
    else memos.push(parsed);
  }
  return { memos, errors };
}
