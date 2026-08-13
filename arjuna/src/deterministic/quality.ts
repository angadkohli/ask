// Data quality & staleness (spec §3.9). Pure checks; the ingest layer stamps
// quality_flag on write, workers re-check at read time.
export type QualityFlag = 'ok' | 'stale' | 'conflicting' | 'missing';

export const STALENESS = {
  quoteInSessionMin: 20,
  fiiHours: 26,
  filingsMarketDayHours: 2,
};

export function quoteQuality(capturedAt: Date, now: Date, inSession: boolean): QualityFlag {
  if (!inSession) return 'ok'; // off-session quotes are last-close by definition
  const ageMin = (now.getTime() - capturedAt.getTime()) / 60_000;
  return ageMin > STALENESS.quoteInSessionMin ? 'stale' : 'ok';
}

export function fiiQuality(lastTradeDateAt: Date, now: Date): QualityFlag {
  const ageH = (now.getTime() - lastTradeDateAt.getTime()) / 3_600_000;
  return ageH > STALENESS.fiiHours ? 'stale' : 'ok';
}

/** MALFUNCTION class check (spec §6.4): corrupted/impossible data. */
export interface CorruptionCheck {
  corrupted: boolean;
  reason?: string;
}

export function checkQuoteSanity(
  price: number,
  prevPrice: number | null,
  hasCorporateAction: boolean
): CorruptionCheck {
  if (!Number.isFinite(price) || price < 0) return { corrupted: true, reason: 'NEGATIVE_OR_NAN_PRICE' };
  if (prevPrice !== null && prevPrice > 0 && !hasCorporateAction) {
    const movePct = Math.abs((price - prevPrice) / prevPrice) * 100;
    if (movePct > 20) return { corrupted: true, reason: 'GT20PCT_TICK_NO_CA' };
  }
  return { corrupted: false };
}
