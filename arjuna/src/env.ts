// Central env access (spec §2.2). No secret ever appears in logs.
export interface ArjunaEnv {
  DATABASE_URL: string;
  ANTHROPIC_API_KEY: string;
  TELEGRAM_BOT_TOKEN: string;
  TELEGRAM_CHAT_ID: string;
  MODE_DEFAULT: string;
  ALERT_DAILY_CAP: number;
  NSE_SCRAPE_ENABLED: boolean;
  LIVE_AUTO_SIGNED_INTENT: string;
  DASHBOARD_PIN: string;
  PORT: number;
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): ArjunaEnv {
  return {
    DATABASE_URL: source.DATABASE_URL ?? '',
    ANTHROPIC_API_KEY: source.ANTHROPIC_API_KEY ?? '',
    TELEGRAM_BOT_TOKEN: source.TELEGRAM_BOT_TOKEN ?? '',
    TELEGRAM_CHAT_ID: source.TELEGRAM_CHAT_ID ?? '',
    MODE_DEFAULT: source.MODE_DEFAULT ?? 'OBSERVE',
    ALERT_DAILY_CAP: Number(source.ALERT_DAILY_CAP ?? 3),
    NSE_SCRAPE_ENABLED: (source.NSE_SCRAPE_ENABLED ?? 'true') === 'true',
    LIVE_AUTO_SIGNED_INTENT: source.LIVE_AUTO_SIGNED_INTENT ?? '',
    DASHBOARD_PIN: source.DASHBOARD_PIN ?? '',
    PORT: Number(source.PORT ?? 3000),
  };
}

export const env = loadEnv();

// I8: LIVE_AUTO is impossible in this build. The signed-intent value is read
// only to assert emptiness; any non-empty value is refused because no
// execution code exists in PH1-PH3 to honor it.
export function assertNoLiveAuto(e: ArjunaEnv = env): void {
  if (e.LIVE_AUTO_SIGNED_INTENT !== '') {
    throw new Error(
      'LIVE_AUTO_SIGNED_INTENT is set but LIVE_AUTO does not exist in this build (PH1-PH3). Unset it.'
    );
  }
}
