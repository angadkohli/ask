// GIFT Nifty (spec §3.2): NSE IX scrape, fallback business page, final
// "(GIFT n/a)". Never fabricated.
import { fetchText } from '../util/http.js';
import { log } from '../log.js';

export interface GiftNifty {
  level: number;
  changePct: number | null;
}

export async function fetchGiftNifty(): Promise<GiftNifty | null> {
  // Primary: NSE IX market-data page
  try {
    const html = await fetchText('https://www.nseix.com/market-data', {
      headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36' },
    });
    const m = html.match(/GIFT\s*NIFTY[\s\S]{0,400}?([\d,]{4,9}\.?\d*)/i);
    if (m) {
      const level = Number(m[1].replace(/,/g, ''));
      if (level > 5_000 && level < 100_000) return { level, changePct: null };
    }
  } catch (e) {
    log.warn('gift', `nseix: ${(e as Error).message}`);
  }
  // Fallback: business news page quoting GIFT Nifty
  try {
    const html = await fetchText(
      'https://www.moneycontrol.com/indian-indices/gift-nifty-9089.html',
      { headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36' } }
    );
    const m = html.match(/(?:lastprice|lastvalue|span[^>]*>)\s*"?([\d,]{4,9}\.\d+)/i);
    if (m) {
      const level = Number(m[1].replace(/,/g, ''));
      if (level > 5_000 && level < 100_000) return { level, changePct: null };
    }
  } catch (e) {
    log.warn('gift', `fallback: ${(e as Error).message}`);
  }
  return null; // renders "(GIFT n/a)"
}
