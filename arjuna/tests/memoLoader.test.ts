import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseMemo, loadMemos } from '../src/memoslib/loader.js';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const memoPath = path.resolve(testDir, '../memos/memo_MM.md');

describe('memo contract (spec 10.1) against the real M&M memo', () => {
  const memo = parseMemo(fs.readFileSync(memoPath, 'utf8'), memoPath);
  it('parses front-matter completely', () => {
    if ('error' in memo) throw new Error(memo.error);
    expect(memo.symbol).toBe('M&M');
    expect(memo.version).toBe('2.0');
    expect(memo.exchange_symbol).toBe('M&M.NS');
    expect(memo.zones).toEqual({
      accumulate_below: 3150,
      strong_buy_below: 3000,
      trim_above: 5000,
      thesis_break_below: 2700,
    });
    expect(memo.max_position_pct).toBe(4);
    expect(memo.sector_index).toBe('^CNXAUTO');
    expect(memo.results_months).toEqual(['May', 'Aug', 'Nov', 'Feb']);
  });
  it('extracts the NEWS QUERY SET', () => {
    if ('error' in memo) throw new Error(memo.error);
    expect(memo.newsQueries).toContain('Mahindra M&M');
    expect(memo.newsQueries).toContain('CAFE-3 norms');
    expect(memo.newsQueries.length).toBeGreaterThanOrEqual(10);
  });
  it('extracts the standing contrarian paragraph', () => {
    if ('error' in memo) throw new Error(memo.error);
    expect(memo.contrarian).toMatch(/bear is not stupid/i);
  });
});

describe('invalid memos are excluded with reasons', () => {
  it('rejects missing keys', () => {
    const r = parseMemo('# X\n```\nsymbol: X\n```\ntext', 'x.md');
    expect('error' in r && r.error).toMatch(/missing keys/);
  });
  it('rejects bad zone ordering', () => {
    const r = parseMemo(
      '```\nsymbol: X\nversion: 1\nexchange_symbol: X.NS\nstatus: W\naccumulate_below: 100\nstrong_buy_below: 200\ntrim_above: 300\nthesis_break_below: 50\nmax_position_pct: 4\nsector_index: ^NSEI\nresults_months: [May]\n```',
      'x.md'
    );
    expect('error' in r && r.error).toMatch(/zone ordering/);
  });
  it('loads the real memos dir: M&M + _MARKET, zero errors', () => {
    const { memos, errors } = loadMemos(path.resolve(testDir, '../memos'));
    expect(errors).toEqual([]);
    expect(memos.map((m) => m.symbol).sort()).toEqual(['M&M', '_MARKET']);
    expect(memos.find((m) => m.isMarket)).toBeTruthy();
  });
});
