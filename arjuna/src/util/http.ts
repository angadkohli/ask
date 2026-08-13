// Error doctrine (spec §2.3): every external call gets a 15s timeout and
// 3 retries at 2s/8s/30s. Final failure surfaces to the caller, which emits
// at most one system note per source per 6h (see systemNotes.ts).
import { log } from '../log.js';

const TIMEOUT_MS = 15_000;
export const RETRY_DELAYS_MS = [2_000, 8_000, 30_000];

export interface FetchOpts {
  headers?: Record<string, string>;
  method?: string;
  body?: string;
  /** override for tests */
  delays?: number[];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function fetchText(url: string, opts: FetchOpts = {}): Promise<string> {
  const delays = opts.delays ?? RETRY_DELAYS_MS;
  let lastErr: Error = new Error('unreachable');
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
      try {
        const res = await fetch(url, {
          method: opts.method ?? 'GET',
          headers: opts.headers,
          body: opts.body,
          signal: ctl.signal,
        });
        if (res.status === 429) {
          // NSE-style rate limit: caller handles the 10-min backoff policy
          throw new RateLimitError(`429 from ${new URL(url).hostname}`);
        }
        if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`);
        return await res.text();
      } finally {
        clearTimeout(timer);
      }
    } catch (e) {
      lastErr = e as Error;
      if (e instanceof RateLimitError) throw e; // no in-loop retry on 429
      if (attempt < delays.length) {
        log.warn('http', `retry ${attempt + 1} for ${new URL(url).hostname}: ${lastErr.message}`);
        await sleep(delays[attempt]);
      }
    }
  }
  throw lastErr;
}

export async function fetchJson<T>(url: string, opts: FetchOpts = {}): Promise<T> {
  const text = await fetchText(url, opts);
  return JSON.parse(text) as T;
}

export class RateLimitError extends Error {}
