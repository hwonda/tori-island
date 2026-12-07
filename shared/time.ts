// Calendar helpers in Korean time (UTC+9, no daylight saving), shared by client and server.
const KST = 9 * 3600 * 1000;
const DAY = 86400 * 1000;

/** "2026-12-03" for the Korean calendar day containing `ms`. */
export function kstDay(ms = Date.now()): string {
  const d = new Date(ms + KST);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/** Epoch ms of 00:00 KST on `day`. */
export function dayStart(day: string): number {
  return Date.parse(`${day}T00:00:00Z`) - KST;
}

/** `day` moved by `n` days. */
export function addDays(day: string, n: number): string {
  return kstDay(dayStart(day) + n * DAY + DAY / 2);
}

/** Monday of the week containing `day` (weeks run Monday to Sunday). */
export function mondayOf(day: string): string {
  const dow = new Date(dayStart(day) + KST).getUTCDay(); // 0 = Sunday
  return addDays(day, -((dow + 6) % 7));
}
