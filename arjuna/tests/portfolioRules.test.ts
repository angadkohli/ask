import { describe, it, expect } from 'vitest';
import { parsePortfolioRules } from '../src/portfolio/rules.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const testDir = path.dirname(fileURLToPath(import.meta.url));

describe('portfolio_rules.md parsing (spec §10.3)', () => {
  it('parses the real config file with correct defaults per spec', () => {
    const md = fs.readFileSync(path.resolve(testDir, '../config/portfolio_rules.md'), 'utf8');
    const rules = parsePortfolioRules(md);
    expect(rules.satellite_direct_equity_cap_pct).toBe(10);
    expect(rules.single_stock_cap_pct).toBe(4);
    expect(rules.sector_cap_pct).toBe(25);
    expect(rules.per_trade_risk_pct).toBe(0.5);
    expect(rules.daily_loss_pct).toBe(2);
    expect(rules.max_drawdown_pct).toBe(10);
    expect(rules.sip_monthly).toBe(350000);
    expect(rules.equity_debt_target).toBe('80/20');
  });

  it('falls back to spec defaults on a missing/empty block', () => {
    const rules = parsePortfolioRules('```\n```');
    expect(rules.single_stock_cap_pct).toBe(4);
    expect(rules.total_financial_assets_ref).toBe(0);
  });
});
