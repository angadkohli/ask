import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSetupCard, loadSetups, setupTradeable, needsTimeStopReview } from '../src/setupslib/loader.js';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const cardPath = path.resolve(testDir, '../setups/EXAMPLE-M&M-SWING-01.md');

describe('Setup Card contract (spec §5.2, §10.2: no card, no trade)', () => {
  it('parses the real example card', () => {
    const card = parseSetupCard(fs.readFileSync(cardPath, 'utf8'), cardPath);
    if ('error' in card) throw new Error(card.error);
    expect(card.symbol).toBe('M&M');
    expect(card.risk_reward).toBeGreaterThanOrEqual(2);
    expect(card.strategy_id).toBe('SWING_MOMENTUM');
  });

  it('rejects risk_reward below 2 (spec §5.2 hard requirement)', () => {
    const bad = parseSetupCard(
      `\`\`\`\nsetup_type: SWING_MOMENTUM\nsymbol: X\nentry_low: 100\nentry_high: 105\nstop: 95\ntarget: 110\nrisk_reward: 1.5\ninvalidation_condition: x\nholding_window_days: 5\nliquidity_check_result: pass\nevent_calendar_clearance: clear\nstrategy_id: SWING_MOMENTUM\ncreated: 2026-01-01\nexpiry: 2026-02-01\n\`\`\``,
      'bad.md'
    );
    expect('error' in bad && bad.error).toMatch(/risk_reward/);
  });

  it('loadSetups finds the real setups dir with zero errors', () => {
    const { setups, errors } = loadSetups(path.resolve(testDir, '../setups'));
    expect(errors).toEqual([]);
    expect(setups.length).toBeGreaterThanOrEqual(1);
  });

  it('setupTradeable gates on expiry, liquidity, event clearance, R/R', () => {
    const card = parseSetupCard(fs.readFileSync(cardPath, 'utf8'), cardPath);
    if ('error' in card) throw new Error(card.error);
    expect(setupTradeable(card, '2026-08-20').tradeable).toBe(true);
    expect(setupTradeable(card, '2026-10-01').reason).toBe('EXPIRED');
    expect(setupTradeable({ ...card, liquidity_check_result: 'fail' }, '2026-08-20').reason).toBe('LIQUIDITY_FAIL');
    expect(setupTradeable({ ...card, event_calendar_clearance: 'blocked' }, '2026-08-20').reason).toBe('EVENT_BLOCKED');
  });

  it('time-stop review flags at 2x the holding window (spec §5.3)', () => {
    const card = parseSetupCard(fs.readFileSync(cardPath, 'utf8'), cardPath);
    if ('error' in card) throw new Error(card.error);
    // holding_window_days = 10 → flag at 20 days
    expect(needsTimeStopReview(card, '2026-08-01', '2026-08-19')).toBe(false);
    expect(needsTimeStopReview(card, '2026-08-01', '2026-08-21')).toBe(true);
  });
});
