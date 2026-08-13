// The Clock (spec §3.1). All crons in IST. No worker exception may kill the
// scheduler (§2.3): every job body is wrapped. /halt pauses every worker.
import cron from 'node-cron';
import { log } from './log.js';
import { getFlag } from './db.js';
import { systemNote } from './systemNotes.js';
import { inMarketSession } from './util/time.js';
import { fetchAndStoreQuotes, UNIVERSE } from './ingest/marketData.js';
import { runPriceCycle } from './stateEngine.js';
import { ingestNews } from './ingest/news.js';
import { ingestGovtFeeds } from './ingest/govt.js';
import { ingestMacroCalendar } from './ingest/macroCalendar.js';
import { fetchFiiDii, fetchFilings, fetchPreOpen } from './ingest/nse.js';
import { fetchGiftNifty } from './ingest/giftNifty.js';
import { fetchAmfiDrift } from './ingest/amfi.js';
import { query } from './db.js';
import { sendTelegram } from './telegram/send.js';
import { buildMorningReport } from './reports/morning.js';
import { buildEveningDigest } from './reports/digest.js';
import { buildWeeklyReport } from './reports/weekly.js';
import { runJudgments } from './intelligence/judgmentRunner.js';
import { recomputeRegimes } from './intelligence/regimeService.js';
import { computeBaseRates } from './intelligence/baseRates.js';
import { resolveDueForecasts } from './intelligence/forecasts.js';
import { getInstrumentMemos } from './memoService.js';
import { latestQuote } from './ingest/marketData.js';
import { num, pct } from './util/text.js';
import { RUNGS } from './deterministic/sources.js';
import { canonicalUrl } from './util/text.js';
import { scanForSignals } from './intelligence/signalScanner.js';
import { writeSnapshot } from './portfolio/snapshots.js';
import { fillDueRejectionCounterfactuals } from './intelligence/rejectionReview.js';
import { refreshAnnualScenarioForecasts } from './intelligence/forecastsExtended.js';
import { computeAllGateStatuses } from './intelligence/gateStatus.js';
import { DEFAULT_ACCOUNT_ID } from './portfolio/ledger.js';

const TZ = { timezone: 'Asia/Kolkata' };

function job(name: string, fn: () => Promise<unknown>): () => void {
  return () => {
    void (async () => {
      try {
        if ((await getFlag('halted')) === 'true') {
          log.info('clock', `${name}: skipped (halted)`);
          return;
        }
        log.info('clock', `${name}: start`);
        await fn();
        log.info('clock', `${name}: done`);
      } catch (e) {
        log.error('clock', `${name}: ${(e as Error).message}`);
        await systemNote(name, `worker failed: ${(e as Error).message}`).catch(() => undefined);
      }
    })();
  };
}

async function ingestFilingsAll(): Promise<void> {
  for (const memo of getInstrumentMemos()) {
    const nseSym = memo.exchange_symbol.replace('.NS', '');
    const filings = await fetchFilings(nseSym);
    for (const f of filings.slice(0, 20)) {
      const url = f.attchmntFile ? canonicalUrl(f.attchmntFile) : `nse://filing/${nseSym}/${f.an_dt}/${f.desc.slice(0, 60)}`;
      await query(
        `INSERT INTO items(source_rung, source_name, url, title, body_excerpt, tags, published_at)
         VALUES($1,'nse_filing',$2,$3,$4,$5,$6) ON CONFLICT(url) DO NOTHING`,
        [
          RUNGS.NSE_FILING,
          url,
          `${f.symbol}: ${f.desc}`,
          f.attchmntText.slice(0, 500),
          [memo.symbol, 'FILING'],
          f.an_dt ? new Date(f.an_dt) : null,
        ]
      );
    }
  }
}

/** Nightly ca_scan: apply pending manual CAs to the quote history (spec
 * §6.2). Judgment-derived 'pending_review' rows wait for /ca add. */
async function caScan(): Promise<void> {
  const pend = await query<{ id: number; symbol: string; ca_type: string; ratio: string | null; ex_date: string | null }>(
    `SELECT id, symbol, ca_type, ratio, ex_date::text FROM corporate_actions
     WHERE applied=false AND ca_type <> 'pending_review' AND ex_date IS NOT NULL AND ex_date <= (now() AT TIME ZONE 'Asia/Kolkata')::date`
  );
  for (const ca of pend.rows) {
    const { priceAdjustmentFactor } = await import('./deterministic/corporateActions.js');
    const f = priceAdjustmentFactor({ symbol: ca.symbol, ca_type: ca.ca_type as never, ratio: ca.ratio, ex_date: ca.ex_date! });
    const memo = getInstrumentMemos().find((m) => m.symbol === ca.symbol);
    const quoteSymbol = memo?.exchange_symbol ?? ca.symbol;
    if (f !== 1) {
      await query(
        `UPDATE quotes SET adj_factor = adj_factor * $1 WHERE symbol=$2 AND captured_at::date < $3::date`,
        [f, quoteSymbol, ca.ex_date]
      );
    }
    await query(`UPDATE corporate_actions SET applied=true WHERE id=$1`, [ca.id]);
    log.info('ca_scan', `${ca.symbol} ${ca.ca_type} ${ca.ratio ?? ''} applied (factor ${f})`);
  }
}

async function preOpenWorker(): Promise<void> {
  const pre = await fetchPreOpen();
  const nifty = await latestQuote('^NSEI');
  if (pre !== null && nifty) {
    const gap = ((pre - nifty.price) / nifty.price) * 100;
    if (Math.abs(gap) > 0.7) {
      await sendTelegram(`⏰ Pre-open gap note: NIFTY indicated ${num(pre)} (${pct(gap)}) vs last close ${num(nifty.price)}.`, { kind: 'preopen' });
    }
  }
}

async function fiiDiiWorker(): Promise<void> {
  const flows = await fetchFiiDii();
  if (!flows) return;
  // date formats vary; store under today's IST date when unparseable
  const dt = /\d{4}-\d{2}-\d{2}/.test(flows.date) ? flows.date : new Date().toISOString().slice(0, 10);
  await query(
    `INSERT INTO fii_dii(trade_date, fii_net_cr, dii_net_cr) VALUES($1,$2,$3)
     ON CONFLICT(trade_date) DO UPDATE SET fii_net_cr=$2, dii_net_cr=$3`,
    [dt, flows.fii_net_cr, flows.dii_net_cr]
  );
}

/** Nightly portfolio worker (PH4): snapshot (both accounts), rejection
 * 90-day counterfactuals, gate status/promotion/demotion checks. */
async function portfolioNightlyWorker(): Promise<void> {
  await writeSnapshot(DEFAULT_ACCOUNT_ID).catch((e) => log.warn('portfolio', `snapshot primary: ${(e as Error).message}`));
  await writeSnapshot(`${DEFAULT_ACCOUNT_ID}_paper`).catch((e) => log.warn('portfolio', `snapshot paper: ${(e as Error).message}`));
  await fillDueRejectionCounterfactuals();
  await computeAllGateStatuses();
}

async function monthlyWorker(): Promise<void> {
  const stats = await query<{ kind: string; n: string }>(
    `SELECT kind, count(*) AS n FROM journal WHERE sent_at > now() - interval '30 days' GROUP BY kind ORDER BY n DESC`
  );
  const drift = await fetchAmfiDrift();
  const lines = [
    `🗓 ARJUNA MONTHLY`,
    `SIP line: ₹3,50,000/mo · step-up 10% each Jan (portfolio_rules).`,
    drift
      ? `80/20 drift: equity ${drift.equityPct.toFixed(1)}% (${drift.outOfBand ? 'OUT OF ±5% BAND — rebalance review' : 'in band'})`
      : `80/20 drift: (n/a)`,
    `Journal 30d: ${stats.rows.map((s) => `${s.kind}×${s.n}`).join(' · ') || 'quiet'}`,
  ];
  await sendTelegram(lines.join('\n'), { kind: 'monthly' });
}

export function startClock(): void {
  const memoSymbols = () => getInstrumentMemos().map((m) => m.exchange_symbol).filter(Boolean);

  cron.schedule('30 1 * * 2-6', job('us_close', () => fetchAndStoreQuotes([...UNIVERSE.us, ...UNIVERSE.cmdtyFx], 'us_close')), TZ);
  cron.schedule('40 5 * * 1-5', job('asia_open', () => fetchAndStoreQuotes(['^N225', '^KS11'], 'asia_open')), TZ);
  cron.schedule('40 6 * * 1-5', job('asia_open2', async () => {
    await fetchAndStoreQuotes(['^HSI', '000001.SS', '^STI'], 'asia_open2');
    await fetchGiftNifty();
  }), TZ);
  cron.schedule('45 7 * * 1-5', job('morning_report', async () => {
    const report = await buildMorningReport();
    await sendTelegram(report, { kind: 'morning_report' });
  }), TZ);
  cron.schedule('8 9 * * 1-5', job('preopen', preOpenWorker), TZ);
  cron.schedule('*/15 9-15 * * 1-5', job('prices', async () => {
    if (!inMarketSession()) return; // 09:15-15:30 guard
    await fetchAndStoreQuotes([...UNIVERSE.india, ...memoSymbols()], 'in_session');
    await runPriceCycle();
    await scanForSignals(); // PH6/PH7: zone crossings → paper fills or live-signal alerts
  }), TZ);
  cron.schedule('*/30 9-16 * * 1-5', job('nse_filings', ingestFilingsAll), TZ);
  cron.schedule('0 */2 * * *', job('news_rss', async () => {
    await ingestNews(getInstrumentMemos());
    await runJudgments();
  }), TZ);
  cron.schedule('0 8,14,20 * * *', job('govt_feeds', async () => {
    await ingestGovtFeeds();
    await runJudgments();
  }), TZ);
  cron.schedule('45 17 * * 1-5', job('fii_dii', fiiDiiWorker), TZ);
  cron.schedule('0 7,18 * * *', job('macro', async () => {
    await fetchAndStoreQuotes([...UNIVERSE.cmdtyFx, '^TNX'], 'macro');
    await ingestMacroCalendar();
    await recomputeRegimes();
  }), TZ);
  cron.schedule('0 19 * * 1-5', job('us_open', () => fetchAndStoreQuotes(UNIVERSE.us, 'us_open')), TZ);
  cron.schedule('0 21 * * *', job('digest', async () => {
    const digest = await buildEveningDigest();
    await sendTelegram(digest, { kind: 'digest' });
  }), TZ);
  cron.schedule('0 20 * * 0', job('weekly', async () => {
    const weekly = await buildWeeklyReport();
    await sendTelegram(weekly, { kind: 'weekly' });
  }), TZ);
  cron.schedule('0 23 * * *', job('amfi_resolve', async () => {
    await fetchAmfiDrift();
    await resolveDueForecasts();
  }), TZ);
  cron.schedule('0 2 * * *', job('base_rates_ca_scan', async () => {
    await computeBaseRates();
    await caScan();
  }), TZ);
  cron.schedule('30 23 * * *', job('portfolio_nightly', portfolioNightlyWorker), TZ); // PH4: snapshots, rejection review, gates
  cron.schedule('0 3 * * *', job('forecasts_extended', refreshAnnualScenarioForecasts), TZ); // PH4: F-D refresh
  cron.schedule('0 9 1 * *', job('monthly', monthlyWorker), TZ);
  log.info('clock', 'all 18 workers scheduled (IST)');
}
