import { describe, expect, it } from 'vitest';
import { formatInterval, gradeCard, newCard, previewDue, Rating, scheduler, State } from '../src/srs/scheduler';

const t0 = new Date('2026-12-28T10:00:00Z');

describe('scheduler', () => {
  it('clamps the retention and reuses schedulers', () => {
    expect(scheduler(0.5)).toBe(scheduler(0.7));
    expect(scheduler(0.99)).toBe(scheduler(0.97));
    expect(scheduler(0.9)).not.toBe(scheduler(0.8));
  });

  it('orders the preview: again < hard < good < easy', () => {
    const p = previewDue(newCard(t0), t0, 0.9);
    expect(+p[Rating.Again]).toBeLessThanOrEqual(+p[Rating.Hard]);
    expect(+p[Rating.Hard]).toBeLessThanOrEqual(+p[Rating.Good]);
    expect(+p[Rating.Good]).toBeLessThan(+p[Rating.Easy]);
  });

  it('moves a card through learning to review with growing intervals', () => {
    let card = newCard(t0);
    let now = t0;
    const intervals: number[] = [];
    for (let i = 0; i < 5; i++) {
      const { card: next } = gradeCard(card, Rating.Good, now, 0.9);
      intervals.push(+next.due - +now);
      now = next.due;
      card = next;
    }
    expect(card.state).toBe(State.Review);
    for (let i = 1; i < intervals.length; i++) expect(intervals[i]).toBeGreaterThanOrEqual(intervals[i - 1]);
    expect(intervals[intervals.length - 1]).toBeGreaterThan(5 * 86400_000);
  });

  it('sends a forgotten review card back to relearning', () => {
    let card = newCard(t0);
    let now = t0;
    for (let i = 0; i < 4; i++) {
      card = gradeCard(card, Rating.Good, now, 0.9).card;
      now = card.due;
    }
    const lapsed = gradeCard(card, Rating.Again, now, 0.9).card;
    expect(lapsed.state).toBe(State.Relearning);
    expect(lapsed.lapses).toBe(1);
    expect(+lapsed.due - +now).toBeLessThan(86400_000);
  });

  it('shows short intervals in the UI language', () => {
    const at = (ms: number) => new Date(+t0 + ms);
    expect(formatInterval(t0, at(10 * 60_000), 'en')).toMatch(/10\s?m/);
    expect(formatInterval(t0, at(3 * 3600_000), 'es')).toMatch(/3\s?h/);
    expect(formatInterval(t0, at(4 * 86400_000), 'pt')).toMatch(/4\s?d/);
    expect(formatInterval(t0, at(90 * 86400_000), 'en')).toMatch(/3\s?m/);
    expect(formatInterval(t0, at(800 * 86400_000), 'en')).toMatch(/2\.2\s?y/);
    expect(formatInterval(t0, t0, 'en')).toMatch(/1\s?m/);
  });
});
