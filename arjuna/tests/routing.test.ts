import { describe, it, expect } from 'vitest';
import { parseJudgment, routeJudgment, type JudgmentShape } from '../src/deterministic/routing.js';

const base: JudgmentShape = {
  relevance: 'medium',
  trigger_matched: 'T1',
  thesis_impact: 'neutral',
  one_line: 'Margin commentary in line with memo expectations.',
  suggested_action: 'none',
  confidence: 'medium',
  policy_channel: null,
  event: {
    entity: 'M&M',
    event_type: 'RESULT',
    amount: null,
    currency: null,
    direction: null,
    already_anticipated: false,
    source_rung: 1,
  },
};

describe('deterministic routing (spec 4.1)', () => {
  it('noise/low → journal · medium → digest · high → instant', () => {
    expect(routeJudgment({ ...base, relevance: 'noise' }).channel).toBe('journal');
    expect(routeJudgment({ ...base, relevance: 'low' }).channel).toBe('journal');
    expect(routeJudgment({ ...base, relevance: 'medium' }).channel).toBe('digest');
    expect(routeJudgment({ ...base, relevance: 'high' }).channel).toBe('instant');
  });
  it("'breaks' forces instant + state machinery even at low relevance", () => {
    const r = routeJudgment({ ...base, relevance: 'low', thesis_impact: 'breaks' });
    expect(r.channel).toBe('instant');
    expect(r.engagesStateMachinery).toBe(true);
  });
  it('event_type consumed first: CORP_ACTION → CA intake; RESULT/REGULATION → event calendar', () => {
    expect(routeJudgment({ ...base, event: { ...base.event, event_type: 'CORP_ACTION' } }).toCorporateActions).toBe(true);
    expect(routeJudgment(base).toEventCalendar).toBe(true);
    expect(routeJudgment({ ...base, event: { ...base.event, event_type: 'REGULATION' } }).toEventCalendar).toBe(true);
    expect(routeJudgment({ ...base, event: { ...base.event, event_type: 'MACRO' } }).toEventCalendar).toBe(false);
  });
});

describe('judgment JSON contract parsing', () => {
  it('accepts a valid contract (with code fences)', () => {
    const j = parseJudgment('```json\n' + JSON.stringify(base) + '\n```');
    expect(j?.relevance).toBe('medium');
  });
  it('rejects invalid enum values and malformed JSON', () => {
    expect(parseJudgment(JSON.stringify({ ...base, relevance: 'huge' }))).toBeNull();
    expect(parseJudgment('not json at all')).toBeNull();
    expect(parseJudgment(JSON.stringify({ relevance: 'high' }))).toBeNull();
  });
  it('trims one_line to 30 words instead of rejecting', () => {
    const long = { ...base, one_line: Array.from({ length: 40 }, (_, i) => `w${i}`).join(' ') };
    const j = parseJudgment(JSON.stringify(long));
    expect(j!.one_line.split(/\s+/).length).toBeLessThanOrEqual(31);
  });
});
