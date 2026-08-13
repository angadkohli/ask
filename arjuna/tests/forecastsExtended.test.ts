import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseMemoScenarios } from '../src/intelligence/forecastsExtended.js';

const testDir = path.dirname(fileURLToPath(import.meta.url));

describe('F-D memo scenario parsing (spec §4.3: memo §SCENARIOS becomes live forecast)', () => {
  it('parses the real M&M memo BASE/BULL/BEAR scenarios summing to 1.0', () => {
    const md = fs.readFileSync(path.resolve(testDir, '../memos/memo_MM.md'), 'utf8');
    const scenarios = parseMemoScenarios(md);
    expect(scenarios).not.toBeNull();
    expect(scenarios).toHaveLength(3);
    const sum = scenarios!.reduce((a, s) => a + s.p, 0);
    expect(sum).toBeCloseTo(1.0, 6);
    expect(scenarios!.find((s) => s.label === 'BASE')?.p).toBeCloseTo(0.55, 6);
    expect(scenarios!.find((s) => s.label === 'BULL')?.p).toBeCloseTo(0.2, 6);
    expect(scenarios!.find((s) => s.label === 'BEAR')?.p).toBeCloseTo(0.25, 6);
  });

  it('returns null when scenarios are missing or malformed', () => {
    expect(parseMemoScenarios('no scenarios here')).toBeNull();
    expect(parseMemoScenarios('- BASE 60%: x\n- BULL 60%: y')).toBeNull(); // sums to 1.2
  });
});
