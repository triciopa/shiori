import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import en from '../src/i18n/en';
import es from '../src/i18n/es';
import pt from '../src/i18n/pt';

type Tree = { [k: string]: string | Tree };

function flatten(tree: Tree, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, v] of Object.entries(tree)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') out.set(key, v);
    else for (const [kk, vv] of flatten(v, key)) out.set(kk, vv);
  }
  return out;
}

const langs = { es: flatten(es as Tree), en: flatten(en as Tree), pt: flatten(pt as Tree) };
const placeholders = (s: string) => [...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return f === 'i18n' || f === 'generated' ? [] : sourceFiles(p);
    return /\.(ts|tsx)$/.test(f) ? [p] : [];
  });
}

describe('translations', () => {
  it('have the same keys in every language', () => {
    const keys = [...langs.es.keys()].sort();
    expect([...langs.en.keys()].sort()).toEqual(keys);
    expect([...langs.pt.keys()].sort()).toEqual(keys);
  });

  it('use the same placeholders in every language', () => {
    for (const [key, text] of langs.es) {
      expect(placeholders(langs.en.get(key)!), `en ${key}`).toEqual(placeholders(text));
      expect(placeholders(langs.pt.get(key)!), `pt ${key}`).toEqual(placeholders(text));
    }
  });

  it('have no empty strings', () => {
    for (const [lang, map] of Object.entries(langs)) for (const [k, v] of map) expect(v.trim(), `${lang} ${k}`).not.toBe('');
  });

  it('cover every key used in the code', () => {
    const src = fileURLToPath(new URL('../src', import.meta.url));
    const missing: string[] = [];
    const has = (key: string) => langs.es.has(key) || langs.es.has(`${key}_one`) || langs.es.has(`${key}_other`);
    for (const file of sourceFiles(src)) {
      const code = readFileSync(file, 'utf8');
      for (const m of code.matchAll(/\bt\(\s*'([a-zA-Z]+\.[a-zA-Z0-9_.]+)'/g)) if (!has(m[1])) missing.push(`${file}: ${m[1]}`);
      // keys built from a template: t(`errors.${code}`) etc. must exist for every value
      for (const m of code.matchAll(/\bt\(\s*`([a-zA-Z]+(?:\.[a-zA-Z]+)*)\.\$\{/g)) {
        const prefix = m[1];
        expect([...langs.es.keys()].some((k) => k.startsWith(`${prefix}.`)), `${file}: ${prefix}.*`).toBe(true);
      }
    }
    expect(missing).toEqual([]);
  });

  it('cover the template keys with all their values', () => {
    for (const code of ['auth', 'config', 'quota', 'network', 'upstream', 'bad_request', 'server', 'generic', 'dailyLimit']) {
      expect(langs.es.has(`errors.${code}`), code).toBe(true);
    }
    for (const c of ['y', 'p', 'b', 'g']) expect(langs.es.has(`highlight.${c}`)).toBe(true);
    for (const g of ['again', 'hard', 'good', 'easy']) expect(langs.es.has(`review.${g}`)).toBe(true);
    for (const f of ['all', 'learning', 'known']) expect(langs.es.has(`vocab.filter.${f}`)).toBe(true);
    for (const s of ['learning', 'known']) expect(langs.es.has(`word.status.${s}`)).toBe(true);
  });
});
