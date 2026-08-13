// Memo access with invalid-memo system notes (spec §10.1) and live
// portfolio_rules.md read (spec §10.3).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadMemos, type Memo } from './memoslib/loader.js';
import { systemNote } from './systemNotes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MEMOS_DIR = path.resolve(__dirname, '../memos');
const RULES_PATH = path.resolve(__dirname, '../config/portfolio_rules.md');

let noted = new Set<string>();

export function getMemos(): Memo[] {
  const { memos, errors } = loadMemos(MEMOS_DIR);
  for (const e of errors) {
    const key = `${e.file}:${e.error}`;
    if (!noted.has(key)) {
      noted.add(key);
      void systemNote('memo_loader', `invalid memo ${e.file}: ${e.error} — excluded`);
    }
  }
  return memos;
}

export function getInstrumentMemos(): Memo[] {
  return getMemos().filter((m) => !m.isMarket);
}

export function getMarketMemo(): Memo | null {
  return getMemos().find((m) => m.isMarket) ?? null;
}

export function getPortfolioRules(): string {
  try {
    return fs.readFileSync(RULES_PATH, 'utf8');
  } catch {
    return '(portfolio_rules.md missing)';
  }
}
