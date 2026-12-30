import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  formName,
  kanjiClass,
  kanjiOf,
  lookupKanji,
  meaningsIn,
  splitKun,
  type KanjiInfo,
  type KanjiNode,
} from '../kanji/data';
import { useSettings } from '../lib/settings';

/** JLPT level, official list, frequency and stroke count. */
export function KanjiBadges({ info }: { info: KanjiInfo }) {
  const { t } = useTranslation();
  const cls = kanjiClass(info.grade);
  return (
    <div className="row wrap kanji-badges">
      {info.jlpt > 0 && <span className="badge jlpt">{t('kanji.jlpt', { n: info.jlpt })}</span>}
      <span className={`badge ${cls === 'hyogai' ? 'warn' : ''}`}>
        {cls === 'kyoiku' ? t('kanji.kyoiku', { n: info.grade }) : t(`kanji.${cls}`)}
      </span>
      {info.freq > 0 && <span className="badge">{t('kanji.freq', { n: info.freq })}</span>}
      {info.strokes > 0 && <span className="badge">{t('kanji.strokes', { count: info.strokes })}</span>}
    </div>
  );
}

function Kun({ kun }: { kun: string }) {
  const { stem, okurigana, prefix, suffix } = splitKun(kun);
  return (
    <span className="kun">
      {suffix && '‐'}
      {stem}
      {okurigana && <span className="okuri">{okurigana}</span>}
      {prefix && '‐'}
    </span>
  );
}

/** On and kun readings, okurigana in a lighter tone. */
export function KanjiReadings({ info, names = false }: { info: KanjiInfo; names?: boolean }) {
  const { t } = useTranslation();
  return (
    <dl className="readings" lang="ja">
      {info.on.length > 0 && (
        <>
          <dt>{t('kanji.on')}</dt>
          <dd>{info.on.join('、')}</dd>
        </>
      )}
      {info.kun.length > 0 && (
        <>
          <dt>{t('kanji.kun')}</dt>
          <dd>
            {info.kun.map((k, i) => (
              <span key={k}>
                {i > 0 && '、'}
                <Kun kun={k} />
              </span>
            ))}
          </dd>
        </>
      )}
      {names && info.nanori.length > 0 && (
        <>
          <dt>{t('kanji.nanori')}</dt>
          <dd>{info.nanori.join('、')}</dd>
        </>
      )}
    </dl>
  );
}

const POSITIONS = new Set(['left', 'right', 'top', 'bottom', 'kamae', 'tare', 'nyo', 'nyoc']);

function useKanjiInfos(chars: string[]): Map<string, KanjiInfo> {
  const [map, setMap] = useState(new Map<string, KanjiInfo>());
  const key = chars.join('');
  useEffect(() => {
    let alive = true;
    Promise.all(chars.map((c) => lookupKanji(c).catch(() => null))).then((infos) => {
      if (!alive) return;
      const m = new Map<string, KanjiInfo>();
      infos.forEach((info, i) => info && m.set(chars[i], info));
      setMap(m);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return map;
}

/** The kanji's components, nested; tapping one marks its strokes. */
export function ComponentTree({
  tree,
  active,
  onSelect,
}: {
  tree: KanjiNode[];
  active?: KanjiNode | null;
  onSelect?: (n: KanjiNode | null) => void;
}) {
  const { t } = useTranslation();
  const { uiLang } = useSettings();
  const chars: string[] = [];
  const collect = (ns: KanjiNode[]) =>
    ns.forEach((n) => {
      chars.push(n.o ?? n.e, n.e);
      if (n.c) collect(n.c);
    });
  collect(tree);
  const infos = useKanjiInfos([...new Set(chars)]);

  const render = (nodes: KanjiNode[], depth: number) =>
    nodes.map((n, i) => {
      const info = infos.get(n.e) ?? (n.o ? infos.get(n.o) : undefined);
      const name = formName(n.e, n.o);
      const meaning = info ? meaningsIn(info, uiLang).slice(0, 2).join(', ') : name?.meaning;
      const linkTo = infos.has(n.e) ? n.e : n.o && infos.has(n.o) ? n.o : null;
      const isActive = active === n;
      return (
        <li key={`${depth}-${i}-${n.e}`}>
          <div className={`component ${isActive ? 'active' : ''}`}>
            <button className="component-main" onClick={() => onSelect?.(isActive ? null : n)} aria-pressed={isActive}>
              <span className="component-char" lang="ja">
                {n.e}
              </span>
              <span className="grow">
                <span className="component-meaning">{meaning || '—'}</span>
                <span className="component-tags small muted">
                  {name && (
                    <span lang="ja" className="radical-name">
                      {name.name}
                    </span>
                  )}
                  {n.r && <span className="tag">{t('kanji.isRadical')}</span>}
                  {n.ph && <span className="tag">{t('kanji.phonetic')}</span>}
                  {n.p && POSITIONS.has(n.p) && <span>{t(`kanji.pos.${n.p}`)}</span>}
                  {n.o && n.o !== n.e && (
                    <span lang="ja">
                      {t('kanji.from')} {n.o}
                    </span>
                  )}
                </span>
              </span>
            </button>
            {linkTo && (
              <Link className="icon-link" to={`/k/${encodeURIComponent(linkTo)}`} aria-label={t('kanji.open', { k: linkTo })}>
                ›
              </Link>
            )}
          </div>
          {n.c && <ul>{render(n.c, depth + 1)}</ul>}
        </li>
      );
    });

  if (!tree.length) return <p className="small muted">{t('kanji.noComponents')}</p>;
  return <ul className="component-tree">{render(tree, 0)}</ul>;
}

/** The kanji of a word with their meanings, each linking to its page. */
export function KanjiBreakdown({ word, onOpen }: { word: string; onOpen?: () => void }) {
  const { uiLang } = useSettings();
  const chars = kanjiOf(word);
  const infos = useKanjiInfos(chars);
  if (!chars.length) return null;
  return (
    <div className="breakdown">
      {chars.map((c) => {
        const info = infos.get(c);
        return (
          <Link key={c} to={`/k/${encodeURIComponent(c)}`} className="breakdown-item" onClick={onOpen}>
            <span className="breakdown-char" lang="ja">
              {c}
            </span>
            <span className="breakdown-meaning">{info ? meaningsIn(info, uiLang).slice(0, 2).join(', ') : '…'}</span>
            {info && (info.on[0] || info.kun[0]) && (
              <span className="breakdown-reading" lang="ja">
                {[info.on[0], info.kun[0] && splitKun(info.kun[0]).stem].filter(Boolean).join('・')}
              </span>
            )}
          </Link>
        );
      })}
    </div>
  );
}
