import { useSyncExternalStore } from 'react';

export type UiLang = 'es' | 'en' | 'pt';
export type FuriganaMode = 'all' | 'new' | 'none';

export interface Settings {
  uiLang: UiLang;
  /** translate dictionary meanings (English) into the interface language */
  translateMeanings: boolean;
  furigana: FuriganaMode;
  /** reading text size multiplier */
  fontScale: number;
  /** null = use the orientation detected on the photo */
  orientation: 'auto' | 'h' | 'v';
  retention: number;
  newPerDay: number;
  maxReviews: number;
  /** studying a kanji also adds a card to write it from memory */
  kanjiWriting: boolean;
  /** a word that reaches the review stage gets a card to pick its kanji */
  composeCards: boolean;
  accessCode: string;
}

const KEY = 'shiori.settings';

export function detectLang(langs: readonly string[] = typeof navigator !== 'undefined' ? navigator.languages ?? [] : []): UiLang {
  for (const l of langs) {
    const p = l.toLowerCase().slice(0, 2);
    if (p === 'es' || p === 'en' || p === 'pt') return p;
  }
  return 'es';
}

export const DEFAULTS: Settings = {
  uiLang: detectLang(),
  translateMeanings: false,
  furigana: 'all',
  fontScale: 1,
  orientation: 'auto',
  retention: 0.9,
  newPerDay: 10,
  maxReviews: 150,
  kanjiWriting: true,
  composeCards: true,
  accessCode: '',
};

function read(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {
    /* storage unavailable */
  }
  return { ...DEFAULTS };
}

let current: Settings = typeof localStorage !== 'undefined' ? read() : { ...DEFAULTS };
const listeners = new Set<() => void>();

export function getSettings(): Settings {
  return current;
}

export function updateSettings(patch: Partial<Settings>): void {
  current = { ...current, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* storage unavailable */
  }
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useSettings(): Settings {
  return useSyncExternalStore(subscribe, getSettings, getSettings);
}
