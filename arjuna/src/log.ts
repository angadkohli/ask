// Minimal structured logger. Secrets are never interpolated by callers;
// scrub() is a belt-and-braces pass over known secret env values (§2.4).
import { env } from './env.js';

function scrub(msg: string): string {
  let out = msg;
  for (const secret of [env.DATABASE_URL, env.ANTHROPIC_API_KEY, env.TELEGRAM_BOT_TOKEN, env.DASHBOARD_PIN]) {
    if (secret && secret.length >= 6) out = out.split(secret).join('[redacted]');
  }
  return out;
}

function line(level: string, ctx: string, msg: string): void {
  console.log(`${new Date().toISOString()} [${level}] [${ctx}] ${scrub(msg)}`);
}

export const log = {
  info: (ctx: string, msg: string) => line('INFO', ctx, msg),
  warn: (ctx: string, msg: string) => line('WARN', ctx, msg),
  error: (ctx: string, msg: string) => line('ERROR', ctx, msg),
};
