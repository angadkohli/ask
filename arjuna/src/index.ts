// ARJUNA entrypoint. Boot order: env sanity → migrations → Telegram bot →
// Clock → dashboard. Dashboard failures never block the engine (§15.4):
// the express server is wrapped and its errors only log.
import express from 'express';
import { env, assertNoLiveAuto } from './env.js';
import { log } from './log.js';
import { runMigrations } from './db.js';
import { startClock } from './scheduler.js';
import { startBot } from './telegram/bot.js';
import { dashboardRouter } from './dashboard/router.js';
import { sendTelegram } from './telegram/send.js';
import { ensureDefaultAccount } from './portfolio/ledger.js';
import { ensurePaperAccount } from './intelligence/paperEngine.js';

async function main(): Promise<void> {
  assertNoLiveAuto(); // I8: any signed-intent value is refused in PH1-PH3
  if (env.MODE_DEFAULT !== 'OBSERVE') {
    // §8.2: first 90 days system-wide OBSERVE; PH1-PH3 support nothing else.
    throw new Error(`MODE_DEFAULT=${env.MODE_DEFAULT} unsupported in this build; use OBSERVE`);
  }
  const missing = ['DATABASE_URL'].filter((k) => !process.env[k]);
  if (missing.length) throw new Error(`missing required env: ${missing.join(', ')}`);

  await runMigrations();
  log.info('boot', 'migrations ok');
  await ensureDefaultAccount();
  await ensurePaperAccount();

  startBot();
  startClock();

  // Dashboard: separate router, wrapped errors, never blocks the engine.
  try {
    const app = express();
    app.use(express.urlencoded({ extended: false }));
    app.get('/', (_req, res) => res.redirect('/app'));
    app.get('/health', (_req, res) => res.json({ ok: true, mode: env.MODE_DEFAULT }));
    app.use(dashboardRouter);
    app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      log.error('dashboard', err.message);
      res.status(500).send('dashboard error (engine unaffected)');
    });
    app.listen(env.PORT, () => log.info('boot', `dashboard on :${env.PORT}/app`));
  } catch (e) {
    log.error('dashboard', `failed to start: ${(e as Error).message} — engine continues`);
  }

  log.info('boot', `ARJUNA online · mode ${env.MODE_DEFAULT} · TZ ${process.env.TZ ?? 'unset'}`);
  await sendTelegram('ARJUNA booted. 🕶 OBSERVE.', { kind: 'boot' }).catch(() => undefined);
}

main().catch((e) => {
  log.error('boot', (e as Error).message);
  process.exit(1);
});
