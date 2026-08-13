// Zone math (pure). Memo zones come from the memo front-matter contract
// (spec §10.1); crossing detection compares consecutive adjusted prices.
export interface MemoZones {
  accumulate_below: number;
  strong_buy_below: number;
  trim_above: number;
  thesis_break_below: number;
}

export type ZoneName = 'accumulate' | 'strong_buy' | 'trim' | 'thesis_break';

export interface ZoneCrossing {
  zone: ZoneName;
  direction: 'into' | 'out_of';
  level: number;
}

/** Which zones is this price currently inside? */
export function zonesAt(price: number, z: MemoZones): ZoneName[] {
  const inZones: ZoneName[] = [];
  if (price < z.thesis_break_below) inZones.push('thesis_break');
  if (price < z.strong_buy_below) inZones.push('strong_buy');
  if (price < z.accumulate_below) inZones.push('accumulate');
  if (price > z.trim_above) inZones.push('trim');
  return inZones;
}

/** Crossings between two consecutive adjusted prices. */
export function detectCrossings(prev: number, curr: number, z: MemoZones): ZoneCrossing[] {
  const out: ZoneCrossing[] = [];
  const checks: Array<[ZoneName, number, 'below' | 'above']> = [
    ['accumulate', z.accumulate_below, 'below'],
    ['strong_buy', z.strong_buy_below, 'below'],
    ['thesis_break', z.thesis_break_below, 'below'],
    ['trim', z.trim_above, 'above'],
  ];
  for (const [zone, level, side] of checks) {
    const wasIn = side === 'below' ? prev < level : prev > level;
    const isIn = side === 'below' ? curr < level : curr > level;
    if (!wasIn && isIn) out.push({ zone, direction: 'into', level });
    if (wasIn && !isIn) out.push({ zone, direction: 'out_of', level });
  }
  return out;
}

/** Distance to the nearest zone boundary, as % of price. Positive = above the level. */
export function nearestZone(price: number, z: MemoZones): { zone: ZoneName; level: number; distPct: number } {
  const levels: Array<[ZoneName, number]> = [
    ['accumulate', z.accumulate_below],
    ['strong_buy', z.strong_buy_below],
    ['trim', z.trim_above],
    ['thesis_break', z.thesis_break_below],
  ];
  let best: { zone: ZoneName; level: number; distPct: number } | null = null;
  for (const [zone, level] of levels) {
    const distPct = ((price - level) / level) * 100;
    if (!best || Math.abs(distPct) < Math.abs(best.distPct)) best = { zone, level, distPct };
  }
  return best!;
}
