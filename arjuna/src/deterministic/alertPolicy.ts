// Silence discipline (spec §1.5, §7.4). Pure decisions; counters persist in DB.
export interface AlertPolicyInput {
  sentInstantToday: number;
  dailyCap: number;
  /** last instant alert for same symbol+direction */
  lastSameKeyAt: Date | null;
  now: Date;
  /** state transitions and malfunctions bypass cooldown; malfunction & breaker also bypass /mute */
  isStateTransition: boolean;
  isMalfunction: boolean;
  mutedUntil: Date | null;
}

export type AlertVerdict = 'send' | 'digest_overflow' | 'suppressed_cooldown' | 'suppressed_muted';

export const COOLDOWN_HOURS = 48;

export function decideAlert(inp: AlertPolicyInput): AlertVerdict {
  if (inp.mutedUntil && inp.now < inp.mutedUntil && !inp.isMalfunction) {
    return 'suppressed_muted';
  }
  if (!inp.isStateTransition && !inp.isMalfunction && inp.lastSameKeyAt) {
    const hours = (inp.now.getTime() - inp.lastSameKeyAt.getTime()) / 3_600_000;
    if (hours < COOLDOWN_HOURS) return 'suppressed_cooldown';
  }
  if (inp.isMalfunction) return 'send'; // malfunctions never wait (spec §6.4)
  if (inp.sentInstantToday >= inp.dailyCap) return 'digest_overflow';
  return 'send';
}
