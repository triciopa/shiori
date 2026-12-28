/**
 * Counts photos sent to Cloud Vision per day on this device. Google has no daily quota for
 * Vision, so the app enforces one to stay within the free monthly units.
 */
const KEY = 'shiori.ocrUsage';

export const DAILY_PHOTO_LIMIT = 30;

const today = () => new Date().toLocaleDateString('sv-SE'); // YYYY-MM-DD in local time

function read(): { day: string; count: number } {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { day: string; count: number } | null;
    if (v && v.day === today()) return v;
  } catch {
    /* ignore */
  }
  return { day: today(), count: 0 };
}

export function photosUsedToday(): number {
  return read().count;
}

export function photosLeftToday(limit = DAILY_PHOTO_LIMIT): number {
  return Math.max(0, limit - read().count);
}

export function countPhoto(): void {
  const v = read();
  try {
    localStorage.setItem(KEY, JSON.stringify({ day: v.day, count: v.count + 1 }));
  } catch {
    /* ignore */
  }
}
