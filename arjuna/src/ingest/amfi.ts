// AMFI NAVs (spec §3.7): parse NAVAll.txt for the configured SIP scheme
// codes; 80/20 drift computation with ±5% band.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchText } from '../util/http.js';
import { log } from '../log.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface SipScheme {
  code: string;
  label: string;
  bucket: 'equity' | 'debt';
}

export function loadSipConfig(): { schemes: SipScheme[]; equityTargetPct: number } {
  const p = path.resolve(__dirname, '../../config/sip_schemes.json');
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

export function parseNavAll(text: string, codes: Set<string>): Map<string, number> {
  const out = new Map<string, number>();
  for (const line of text.split('\n')) {
    const parts = line.split(';');
    if (parts.length < 5) continue;
    const code = parts[0].trim();
    if (!codes.has(code)) continue;
    const nav = Number(parts[4]);
    if (Number.isFinite(nav)) out.set(code, nav);
  }
  return out;
}

export interface DriftResult {
  equityPct: number;
  debtPct: number;
  drift: number; // equityPct − target
  outOfBand: boolean;
  navs: Map<string, number>;
}

/** Drift needs unit balances to be meaningful; until PH4 provides them we
 * weight schemes equally within each bucket (documented in DECISIONS.md). */
export function computeDrift(navs: Map<string, number>, schemes: SipScheme[], equityTargetPct: number): DriftResult | null {
  const eq = schemes.filter((s) => s.bucket === 'equity' && navs.has(s.code));
  const db = schemes.filter((s) => s.bucket === 'debt' && navs.has(s.code));
  if (eq.length === 0 || db.length === 0) return null;
  const eqVal = eq.reduce((a, s) => a + navs.get(s.code)!, 0) / eq.length;
  const dbVal = db.reduce((a, s) => a + navs.get(s.code)!, 0) / db.length;
  const total = eqVal + dbVal;
  const equityPct = (eqVal / total) * 100;
  const drift = equityPct - equityTargetPct;
  return { equityPct, debtPct: 100 - equityPct, drift, outOfBand: Math.abs(drift) > 5, navs };
}

export async function fetchAmfiDrift(): Promise<DriftResult | null> {
  try {
    const cfg = loadSipConfig();
    const text = await fetchText('https://www.amfiindia.com/spages/NAVAll.txt');
    const navs = parseNavAll(text, new Set(cfg.schemes.map((s) => s.code)));
    return computeDrift(navs, cfg.schemes, cfg.equityTargetPct);
  } catch (e) {
    log.warn('amfi', (e as Error).message);
    return null;
  }
}
