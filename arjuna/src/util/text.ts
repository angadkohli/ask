// Text utilities: title trigram similarity for news dedupe (spec §3.4).
export function trigrams(s: string): Set<string> {
  const norm = ` ${s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()} `;
  const grams = new Set<string>();
  for (let i = 0; i <= norm.length - 3; i++) grams.add(norm.slice(i, i + 3));
  return grams;
}

/** Jaccard similarity over character trigrams; dedupe threshold 0.85 */
export function trigramSimilarity(a: string, b: string): number {
  const ga = trigrams(a);
  const gb = trigrams(b);
  if (ga.size === 0 || gb.size === 0) return 0;
  let inter = 0;
  for (const g of ga) if (gb.has(g)) inter++;
  return inter / (ga.size + gb.size - inter);
}

export const DEDUPE_THRESHOLD = 0.85;

export function isDuplicateTitle(title: string, existing: string[]): boolean {
  return existing.some((t) => trigramSimilarity(title, t) > DEDUPE_THRESHOLD);
}

/** Canonicalize a URL for dedupe: strip tracking params, fragments, trailing slash */
export function canonicalUrl(raw: string): string {
  try {
    const u = new URL(raw);
    const drop = [...u.searchParams.keys()].filter((k) => /^(utm_|fbclid|gclid|ref$|source$)/i.test(k));
    for (const k of drop) u.searchParams.delete(k);
    u.hash = '';
    let s = u.toString();
    if (s.endsWith('/')) s = s.slice(0, -1);
    return s;
  } catch {
    return raw;
  }
}

/** Format a number with sign, e.g. +0.42% */
export function pct(n: number | null | undefined, digits = 1): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '(n/a)';
  const s = n >= 0 ? '+' : '';
  return `${s}${n.toFixed(digits)}%`;
}

export function num(n: number | null | undefined, digits = 0): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '(n/a)';
  return n.toLocaleString('en-IN', { maximumFractionDigits: digits, minimumFractionDigits: digits });
}
