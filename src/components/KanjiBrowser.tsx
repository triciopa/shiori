import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { db } from '../db/db';
import { getKanjiList, kanjiOf, type ListedKanji } from '../kanji/data';
import { searchKanji } from '../kanji/search';
import { useSettings } from '../lib/settings';
import { Empty, Spinner } from './ui';

type Level = 'mine' | 5 | 4 | 3 | 2 | 1;
const PAGE = 120;

/** The kanji dictionary: your kanji, kanji by JLPT level, and search. */
export default function KanjiBrowser({ query }: { query: string }) {
  const { t } = useTranslation();
  const { uiLang } = useSettings();
  const [list, setList] = useState<ListedKanji[] | null>(null);
  const [error, setError] = useState(false);
  const [level, setLevel] = useState<Level>('mine');
  const [limit, setLimit] = useState(PAGE);
  const rows = useLiveQuery(() => db.kanji.toArray(), []);
  const words = useLiveQuery(() => db.words.toArray(), []);

  useEffect(() => {
    getKanjiList()
      .then(setList)
      .catch(() => setError(true));
  }, []);
  useEffect(() => setLimit(PAGE), [level, query]);

  const status = useMemo(() => new Map((rows ?? []).map((r) => [r.char, r.status])), [rows]);
  const byChar = useMemo(() => new Map((list ?? []).map((k) => [k.ch, k])), [list]);

  /** kanji you study or know, then the ones in your words */
  const mine = useMemo(() => {
    const chars: string[] = [];
    const add = (c: string) => !chars.includes(c) && chars.push(c);
    (rows ?? [])
      .slice()
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .forEach((r) => add(r.char));
    (words ?? [])
      .slice()
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .forEach((w) => kanjiOf(w.lemma).forEach(add));
    return chars;
  }, [rows, words]);

  if (error) return <div className="notice error">{t('word.lookupError')}</div>;
  if (!list) return <Spinner />;

  const q = query.trim();
  const shown: string[] = q
    ? searchKanji(list, q, uiLang).map((k) => k.ch)
    : level === 'mine'
      ? mine
      : list.filter((k) => k.jlpt === level).map((k) => k.ch);

  return (
    <div className="stack">
      {!q && (
        <div className="chips">
          {(['mine', 5, 4, 3, 2, 1] as Level[]).map((l) => (
            <button key={l} className={`chip ${level === l ? 'on' : ''}`} onClick={() => setLevel(l)}>
              {l === 'mine' ? t('vocab.yourKanji') : `N${l}`}
            </button>
          ))}
        </div>
      )}
      {!q && level !== 'mine' && <p className="small muted">{t('vocab.levelCount', { count: shown.length, n: level })}</p>}
      {shown.length === 0 && (
        <div className="card">
          <Empty glyph="字" title={q ? t('vocab.noKanjiFound') : t('vocab.emptyKanji')}>
            {!q && <p className="small">{t('vocab.emptyKanjiBody')}</p>}
          </Empty>
        </div>
      )}
      <div className="kanji-grid-browse">
        {shown.slice(0, limit).map((ch) => {
          const k = byChar.get(ch);
          const st = status.get(ch);
          const meaning = k ? (uiLang !== 'en' && k.meanings[uiLang]) || k.meanings.en : '';
          return (
            <Link key={ch} to={`/k/${encodeURIComponent(ch)}`} className={`kanji-cell ${st ?? ''}`}>
              <span className="kanji-cell-char" lang="ja">
                {ch}
              </span>
              <span className="kanji-cell-meaning">{meaning.split(';')[0] || '·'}</span>
              {k && k.jlpt > 0 && (q || level === 'mine') && <span className="kanji-cell-level">N{k.jlpt}</span>}
            </Link>
          );
        })}
      </div>
      {shown.length > limit && (
        <button className="btn block" onClick={() => setLimit((l) => l + PAGE)}>
          {t('vocab.showMore', { count: shown.length - limit })}
        </button>
      )}
    </div>
  );
}
