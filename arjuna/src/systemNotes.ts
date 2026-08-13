// One system note per source per 6h (spec §2.3), delivered via Telegram
// and journaled.
import { query } from './db.js';
import { sendTelegram } from './telegram/send.js';
import { log } from './log.js';

export async function systemNote(source: string, message: string): Promise<void> {
  const key = `sysnote:${source}`;
  const recent = await query(
    `SELECT 1 FROM journal WHERE kind='system_note' AND memo_symbol=$1 AND sent_at > now() - interval '6 hours'`,
    [key]
  );
  if (recent.rowCount) return;
  await query(`INSERT INTO journal(kind, memo_symbol, content) VALUES('system_note',$1,$2)`, [key, message]);
  log.warn('sysnote', `${source}: ${message}`);
  await sendTelegram(`⚙️ System note (${source}): ${message}`).catch(() => undefined);
}
