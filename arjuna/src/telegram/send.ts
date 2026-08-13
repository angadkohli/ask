// Outbound Telegram. EVERY message passes the language guardrail (§1.4)
// and is journaled. Only TELEGRAM_CHAT_ID is ever addressed (§2.4).
import { env } from '../env.js';
import { log } from '../log.js';
import { enforceOutbound } from '../deterministic/guardrail.js';
import { query } from '../db.js';

export async function sendTelegram(
  text: string,
  opts: { kind?: string; memoSymbol?: string; priceAtAlert?: number; skipJournal?: boolean } = {}
): Promise<boolean> {
  const finalText = enforceOutbound(text);
  if (!opts.skipJournal) {
    await query(
      `INSERT INTO journal(kind, memo_symbol, content, price_at_alert) VALUES($1,$2,$3,$4)`,
      [opts.kind ?? 'message', opts.memoSymbol ?? null, finalText, opts.priceAtAlert ?? null]
    ).catch((e) => log.warn('telegram', `journal write failed: ${e.message}`));
  }
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    log.warn('telegram', 'not configured; message journaled only');
    return false;
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text: finalText, disable_web_page_preview: true }),
    });
    if (!res.ok) {
      log.warn('telegram', `sendMessage HTTP ${res.status}`);
      return false;
    }
    return true;
  } catch (e) {
    log.warn('telegram', (e as Error).message);
    return false;
  }
}
