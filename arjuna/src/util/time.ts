// IST helpers. The process runs with TZ=Asia/Kolkata, but every function
// here computes explicitly from UTC so behavior never depends on host TZ.
const IST_OFFSET_MIN = 330; // +05:30, no DST

export function nowIST(date: Date = new Date()): Date {
  return new Date(date.getTime() + IST_OFFSET_MIN * 60_000);
}

/** 'HH:MM' in IST */
export function istHHMM(date: Date = new Date()): string {
  const d = nowIST(date);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

/** 'YYYY-MM-DD' in IST */
export function istDate(date: Date = new Date()): string {
  return nowIST(date).toISOString().slice(0, 10);
}

/** e.g. 'Thu 13 Aug' */
export function istDayLabel(date: Date = new Date()): string {
  const d = nowIST(date);
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${days[d.getUTCDay()]} ${String(d.getUTCDate()).padStart(2, '0')} ${months[d.getUTCMonth()]}`;
}

/** NSE cash session guard: true between 09:15 and 15:30 IST on Mon-Fri */
export function inMarketSession(date: Date = new Date()): boolean {
  const d = nowIST(date);
  const dow = d.getUTCDay();
  if (dow === 0 || dow === 6) return false;
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  return mins >= 9 * 60 + 15 && mins <= 15 * 60 + 30;
}

export function minutesBetween(a: Date, b: Date): number {
  return Math.abs(a.getTime() - b.getTime()) / 60_000;
}
