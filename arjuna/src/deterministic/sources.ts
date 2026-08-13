// Source policy (spec §3.4): the loader refuses banned source URLs.
const BANNED_URL_PATTERNS = [
  /sure[-_]?shot/i,
  /tips?4?trade/i,
  /stock[-_]?tips?/i,
  /intraday[-_]?tips?/i,
  /astro/i, // technical-astrology blogs
  /jackpot[-_]?calls?/i,
  /multibagger[-_]?tips?/i,
];

export function isBannedSource(url: string): boolean {
  return BANNED_URL_PATTERNS.some((re) => re.test(url));
}

/** Source rung ladder (lower = more authoritative). */
export const RUNGS = {
  NSE_FILING: 1,
  GOVT: 2,
  RBI_SEBI: 2,
  EXCHANGE_DATA: 3,
  GOOGLE_NEWS: 4,
  ET_MARKETS_RSS: 5,
  PL_RESEARCH_RSS: 6,
} as const;
