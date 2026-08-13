// Parses config/portfolio_rules.md's front-matter block (spec §10.3),
// read live on every call — no caching, so an owner edit takes effect
// immediately without a redeploy.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RULES_PATH = path.resolve(__dirname, '../../config/portfolio_rules.md');

export interface PortfolioRules {
  total_financial_assets_ref: number;
  satellite_direct_equity_cap_pct: number;
  single_stock_cap_pct: number;
  sector_cap_pct: number;
  unlisted_sleeve_cap_pct: number;
  tranche_style: string;
  per_trade_risk_pct: number;
  daily_loss_pct: number;
  max_drawdown_pct: number;
  sip_monthly: number;
  sip_stepup: string;
  equity_debt_target: string;
}

export function parsePortfolioRules(md: string): PortfolioRules {
  const m = md.match(/```\n?([\s\S]*?)```/);
  const fm: Record<string, string> = {};
  if (m) {
    for (const line of m[1].split('\n')) {
      const kv = line.match(/^([a-z_]+):\s*(.+?)(\s+#.*)?$/);
      if (kv) fm[kv[1]] = kv[2].trim();
    }
  }
  const num = (k: string, d: number) => (fm[k] !== undefined && !Number.isNaN(Number(fm[k])) ? Number(fm[k]) : d);
  return {
    total_financial_assets_ref: num('total_financial_assets_ref', 0),
    satellite_direct_equity_cap_pct: num('satellite_direct_equity_cap_pct', 10),
    single_stock_cap_pct: num('single_stock_cap_pct', 4),
    sector_cap_pct: num('sector_cap_pct', 25),
    unlisted_sleeve_cap_pct: num('unlisted_sleeve_cap_pct', 5),
    tranche_style: fm.tranche_style ?? 'thirds',
    per_trade_risk_pct: num('per_trade_risk_pct', 0.5),
    daily_loss_pct: num('daily_loss_pct', 2),
    max_drawdown_pct: num('max_drawdown_pct', 10),
    sip_monthly: num('sip_monthly', 0),
    sip_stepup: fm.sip_stepup ?? '',
    equity_debt_target: fm.equity_debt_target ?? '80/20',
  };
}

export async function getPortfolioRulesParsed(): Promise<PortfolioRules> {
  try {
    return parsePortfolioRules(fs.readFileSync(RULES_PATH, 'utf8'));
  } catch {
    return parsePortfolioRules('```\n```');
  }
}
