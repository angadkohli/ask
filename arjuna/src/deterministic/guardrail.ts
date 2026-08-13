// Language guardrail (spec §1.4). Applied to EVERY outbound message.
const BANNED = [
  'guaranteed',
  'sure-shot',
  'sure shot',
  'definitely will',
  'target hit certain',
];

export const FOOTER = 'Not advice. Your rules, applied.';

/** Returns list of banned phrases found (empty = clean). "sure" alone is
 * banned as a certainty claim; match it as a word to avoid false hits on
 * e.g. "pressure"/"measure". */
export function bannedPhrases(text: string): string[] {
  const lower = text.toLowerCase();
  const hits = BANNED.filter((b) => lower.includes(b));
  if (/\bsure\b/.test(lower)) hits.push('sure');
  return hits;
}

/** Final gate before any outbound send: strip banned certainty language
 * (replace with '[removed]') and guarantee the footer. */
export function enforceOutbound(text: string): string {
  let out = text;
  for (const b of BANNED) {
    out = out.replace(new RegExp(b.replace(/[-\s]/g, '[-\\s]'), 'gi'), '[removed]');
  }
  out = out.replace(/\bsure\b/gi, '[removed]');
  if (!out.trimEnd().endsWith(FOOTER)) out = `${out.trimEnd()}\n${FOOTER}`;
  return out;
}
