import { describe, it, expect } from 'vitest';
import { bannedPhrases, enforceOutbound, FOOTER } from '../src/deterministic/guardrail.js';

describe('language guardrail (spec 1.4)', () => {
  it('flags every banned phrase', () => {
    expect(bannedPhrases('This is guaranteed to work')).toContain('guaranteed');
    expect(bannedPhrases('a sure-shot winner')).toContain('sure-shot');
    expect(bannedPhrases('it definitely will hit')).toContain('definitely will');
    expect(bannedPhrases('target hit certain')).toContain('target hit certain');
    expect(bannedPhrases('I am sure about this')).toContain('sure');
  });
  it('does not false-positive on containing words', () => {
    expect(bannedPhrases('pressure on margins; measured response')).toEqual([]);
  });
  it('every outbound ends with the footer', () => {
    const out = enforceOutbound('Nifty closed flat.');
    expect(out.endsWith(FOOTER)).toBe(true);
  });
  it('strips banned certainty language and keeps a single footer', () => {
    const out = enforceOutbound(`This is a sure-shot buy. ${FOOTER}`);
    expect(out).not.toMatch(/sure-shot/i);
    expect(out.split(FOOTER).length - 1).toBe(1);
  });
});
