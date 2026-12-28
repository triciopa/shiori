import { createEmptyCard, fsrs, generatorParameters, Rating, State, type Card, type FSRS, type Grade } from 'ts-fsrs';

export { Rating, State };
export type { Card, Grade };

export const GRADES: Grade[] = [Rating.Again, Rating.Hard, Rating.Good, Rating.Easy];

const schedulers = new Map<number, FSRS>();

export function scheduler(retention = 0.9): FSRS {
  const r = Math.min(0.97, Math.max(0.7, retention));
  let s = schedulers.get(r);
  if (!s) {
    s = fsrs(generatorParameters({ request_retention: r, maximum_interval: 36500, enable_fuzz: true, enable_short_term: true }));
    schedulers.set(r, s);
  }
  return s;
}

export function newCard(now: Date = new Date()): Card {
  return createEmptyCard(now);
}

/** Due date each grade would give, to show on the buttons. */
export function previewDue(card: Card, now: Date, retention: number): Record<number, Date> {
  const preview = scheduler(retention).repeat(card, now);
  const out: Record<number, Date> = {};
  for (const g of GRADES) out[g] = preview[g].card.due;
  return out;
}

export function gradeCard(card: Card, grade: Grade, now: Date, retention: number) {
  return scheduler(retention).next(card, now, grade);
}

/** Short, localized interval such as "10 min", "3 d", "2 mo". */
export function formatInterval(from: Date, to: Date, lang: string): string {
  const mins = Math.max(1, Math.round((to.getTime() - from.getTime()) / 60000));
  const fmt = (n: number, unit: 'minute' | 'hour' | 'day' | 'month' | 'year') =>
    new Intl.NumberFormat(lang, { style: 'unit', unit, unitDisplay: 'narrow', maximumFractionDigits: 1 }).format(n);
  if (mins < 60) return fmt(mins, 'minute');
  const hours = mins / 60;
  if (hours < 24) return fmt(Math.round(hours), 'hour');
  const days = hours / 24;
  if (days < 30) return fmt(Math.round(days), 'day');
  if (days < 365) return fmt(Math.round((days / 30) * 10) / 10, 'month');
  return fmt(Math.round((days / 365) * 10) / 10, 'year');
}
