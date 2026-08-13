// Setup Card loader (spec §5.2, §10.2): one page per /setups/<id>.md. No
// card, no trade. TRADE book's gate — mirrors the memo loader's contract
// pattern but with its own fields and R/R validation.
import fs from 'node:fs';
import path from 'node:path';

export type SetupType = 'SWING_MOMENTUM' | 'MEAN_REVERSION' | string;

export interface SetupCard {
  id: string;
  setup_type: SetupType;
  symbol: string;
  entry_low: number;
  entry_high: number;
  stop: number;
  target: number;
  risk_reward: number;
  invalidation_condition: string;
  holding_window_days: number;
  liquidity_check_result: 'pass' | 'fail';
  event_calendar_clearance: 'clear' | 'blocked';
  strategy_id: string;
  created: string; // YYYY-MM-DD
  expiry: string; // YYYY-MM-DD
  file: string;
}

const REQUIRED_KEYS = [
  'setup_type',
  'symbol',
  'entry_low',
  'entry_high',
  'stop',
  'target',
  'risk_reward',
  'invalidation_condition',
  'holding_window_days',
  'liquidity_check_result',
  'event_calendar_clearance',
  'strategy_id',
  'created',
  'expiry',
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

export function parseSetupCard(md: string, file: string): SetupCard | { error: string } {
  const fm = parseFrontMatter(md);
  if (!fm) return { error: 'no front-matter block' };
  const missing = REQUIRED_KEYS.filter((k) => !(k in fm));
  if (missing.length) return { error: `missing keys: ${missing.join(', ')}` };
  const numKeys = ['entry_low', 'entry_high', 'stop', 'target', 'risk_reward', 'holding_window_days'];
  for (const k of numKeys) {
    if (Number.isNaN(Number(fm[k]))) return { error: `non-numeric ${k}: ${fm[k]}` };
  }
  const risk_reward = Number(fm.risk_reward);
  if (risk_reward < 2) return { error: `risk_reward ${risk_reward} < 2 (spec §5.2 requires >= 2)` };
  if (!['pass', 'fail'].includes(fm.liquidity_check_result)) return { error: 'liquidity_check_result must be pass|fail' };
  if (!['clear', 'blocked'].includes(fm.event_calendar_clearance)) return { error: 'event_calendar_clearance must be clear|blocked' };
  const id = path.basename(file, '.md');
  return {
    id,
    setup_type: fm.setup_type,
    symbol: fm.symbol,
    entry_low: Number(fm.entry_low),
    entry_high: Number(fm.entry_high),
    stop: Number(fm.stop),
    target: Number(fm.target),
    risk_reward,
    invalidation_condition: fm.invalidation_condition,
    holding_window_days: Number(fm.holding_window_days),
    liquidity_check_result: fm.liquidity_check_result as 'pass' | 'fail',
    event_calendar_clearance: fm.event_calendar_clearance as 'clear' | 'blocked',
    strategy_id: fm.strategy_id,
    created: fm.created,
    expiry: fm.expiry,
    file,
  };
}

export interface SetupLoadResult {
  setups: SetupCard[];
  errors: Array<{ file: string; error: string }>;
}

export function loadSetups(dir: string): SetupLoadResult {
  const setups: SetupCard[] = [];
  const errors: Array<{ file: string; error: string }> = [];
  if (!fs.existsSync(dir)) return { setups, errors: [] };
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort()) {
    const full = path.join(dir, f);
    const parsed = parseSetupCard(fs.readFileSync(full, 'utf8'), full);
    if ('error' in parsed) errors.push({ file: f, error: parsed.error });
    else setups.push(parsed);
  }
  return { setups, errors };
}

export function isExpired(setup: SetupCard, today: string): boolean {
  return today > setup.expiry;
}

/** No card, no trade: a TRADE-book proposal must cite a non-expired,
 * liquidity-passed, event-clear card. */
export function setupTradeable(setup: SetupCard, today: string): { tradeable: boolean; reason?: string } {
  if (isExpired(setup, today)) return { tradeable: false, reason: 'EXPIRED' };
  if (setup.liquidity_check_result !== 'pass') return { tradeable: false, reason: 'LIQUIDITY_FAIL' };
  if (setup.event_calendar_clearance !== 'clear') return { tradeable: false, reason: 'EVENT_BLOCKED' };
  if (setup.risk_reward < 2) return { tradeable: false, reason: 'RR_BELOW_2' };
  return { tradeable: true };
}

/** Time-stop flag (spec §5.3): auto-flag for close review at 2x intended
 * holding window. */
export function needsTimeStopReview(setup: SetupCard, entryDate: string, today: string): boolean {
  const entry = new Date(entryDate);
  const now = new Date(today);
  const daysHeld = (now.getTime() - entry.getTime()) / 86_400_000;
  return daysHeld >= 2 * setup.holding_window_days;
}
