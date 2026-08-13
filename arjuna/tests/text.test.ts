import { describe, it, expect } from 'vitest';
import { trigramSimilarity, isDuplicateTitle, canonicalUrl } from '../src/util/text.js';
import { isBannedSource } from '../src/deterministic/sources.js';
import { parseRss } from '../src/util/rss.js';

describe('news dedupe (spec 3.4)', () => {
  it('near-identical titles exceed 0.85 similarity', () => {
    const a = 'Mahindra Q1 FY27 profit rises 37% to Rs 5,997 crore';
    const b = 'Mahindra Q1 FY27 profit rises 37% to Rs 5997 crore';
    expect(trigramSimilarity(a, b)).toBeGreaterThan(0.85);
    expect(isDuplicateTitle(a, [b])).toBe(true);
  });
  it('different stories fall below threshold', () => {
    const a = 'Mahindra Q1 profit rises 37%';
    const b = 'Tata Motors EV sales double in July';
    expect(trigramSimilarity(a, b)).toBeLessThan(0.85);
  });
  it('canonical URL strips tracking params and fragments', () => {
    expect(canonicalUrl('https://x.com/a?utm_source=t&id=1#frag')).toBe('https://x.com/a?id=1');
  });
});

describe('banned sources refused by loader (spec 3.4)', () => {
  it('refuses tip/astrology/sure-shot domains', () => {
    expect(isBannedSource('https://sureshot-tips.example.com/calls')).toBe(true);
    expect(isBannedSource('https://astrostocks.example.in/nifty')).toBe(true);
    expect(isBannedSource('https://jackpot-calls.example.com')).toBe(true);
    expect(isBannedSource('https://economictimes.indiatimes.com/markets/article')).toBe(false);
  });
});

describe('RSS parser', () => {
  it('extracts items with CDATA titles and pubDates', () => {
    const xml = `<rss><channel>
      <item><title><![CDATA[M&M Q1 results beat]]></title><link>https://ex.com/1</link>
      <pubDate>Wed, 13 Aug 2026 07:00:00 GMT</pubDate><description>PAT up 37%</description></item>
      <item><title>Second story</title><link>https://ex.com/2</link></item>
    </channel></rss>`;
    const items = parseRss(xml);
    expect(items).toHaveLength(2);
    expect(items[0].title).toBe('M&M Q1 results beat');
    expect(items[0].pubDate?.getUTCFullYear()).toBe(2026);
    expect(items[1].pubDate).toBeNull();
  });
});
