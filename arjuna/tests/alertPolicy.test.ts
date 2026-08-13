import { describe, it, expect } from 'vitest';
import { decideAlert } from '../src/deterministic/alertPolicy.js';

const now = new Date('2026-08-13T10:00:00Z');
const base = {
  sentInstantToday: 0,
  dailyCap: 3,
  lastSameKeyAt: null,
  now,
  isStateTransition: false,
  isMalfunction: false,
  mutedUntil: null,
};

describe('silence discipline (spec 1.5, 7.4)', () => {
  it('sends under the cap', () => {
    expect(decideAlert(base)).toBe('send');
  });
  it('cap reached → overflow to evening digest', () => {
    expect(decideAlert({ ...base, sentInstantToday: 3 })).toBe('digest_overflow');
  });
  it('48h cooldown for same symbol+direction', () => {
    const recent = new Date(now.getTime() - 24 * 3_600_000);
    expect(decideAlert({ ...base, lastSameKeyAt: recent })).toBe('suppressed_cooldown');
    const old = new Date(now.getTime() - 49 * 3_600_000);
    expect(decideAlert({ ...base, lastSameKeyAt: old })).toBe('send');
  });
  it('state transitions bypass cooldown but not the cap', () => {
    const recent = new Date(now.getTime() - 1 * 3_600_000);
    expect(decideAlert({ ...base, lastSameKeyAt: recent, isStateTransition: true })).toBe('send');
    expect(decideAlert({ ...base, sentInstantToday: 5, isStateTransition: true })).toBe('digest_overflow');
  });
  it('malfunctions bypass everything including /mute (spec 6.4/7.0)', () => {
    const muted = new Date(now.getTime() + 3_600_000);
    expect(decideAlert({ ...base, mutedUntil: muted, sentInstantToday: 9, isMalfunction: true })).toBe('send');
  });
  it('/mute suppresses ordinary alerts', () => {
    const muted = new Date(now.getTime() + 3_600_000);
    expect(decideAlert({ ...base, mutedUntil: muted })).toBe('suppressed_muted');
  });
});
