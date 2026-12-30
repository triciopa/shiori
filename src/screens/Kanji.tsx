import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { ComponentTree, KanjiBadges, KanjiReadings } from '../components/KanjiParts';
import StrokeOrder from '../components/StrokeOrder';
import { Empty, Icon, Segmented, Sheet, Spinner, TopBar, useToast } from '../components/ui';
import WordEntrySheet from '../components/WordEntrySheet';
import WritingPad from '../components/WritingPad';
import { db } from '../db/db';
import { addKanjiToReview, markKanjiKnown, setKanjiStatus } from '../db/repo';
import {
  formName,
  getKanjiExtras,
  getStrokes,
  lookupKanji,
  meaningsIn,
  radicalByNumber,
  radicalNode,
  type KanjiExtras,
  type KanjiInfo,
  type KanjiNode,
  type KanjiStrokes,
} from '../kanji/data';
import { useSettings } from '../lib/settings';

interface Loaded {
  info: KanjiInfo | null;
  strokes: KanjiStrokes | null;
  extras: KanjiExtras;
}

export default function Kanji() {
  const { t } = useTranslation();
  const settings = useSettings();
  const toast = useToast();
  const ch = decodeURIComponent(useParams().ch ?? '');
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState(false);
  const [run, setRun] = useState(0);
  const [step, setStep] = useState<number | null>(null);
  const [numbers, setNumbers] = useState(false);
  const [active, setActive] = useState<KanjiNode | null>(null);
  const [practice, setPractice] = useState<'trace' | 'memory' | null>(null);
  const [entry, setEntry] = useState<{ word: string; reading: string } | null>(null);

  useEffect(() => {
    let alive = true;
    setData(null);
    setError(false);
    setStep(null);
    setActive(null);
    Promise.all([lookupKanji(ch), getStrokes(ch), getKanjiExtras(ch)])
      .then(([info, strokes, extras]) => alive && setData({ info, strokes, extras }))
      .catch(() => alive && setError(true));
    window.scrollTo(0, 0);
    return () => {
      alive = false;
    };
  }, [ch]);

  const row = useLiveQuery(() => db.kanji.get(ch), [ch]);
  const myWords = useLiveQuery(
    () =>
      db.words
        .filter((w) => w.lemma.includes(ch))
        .limit(30)
        .toArray(),
    [ch],
  );
  const wordStatus = useLiveQuery(async () => new Map((await db.words.toArray()).map((w) => [w.lemma, w.status])), []);

  const info = data?.info;
  const strokes = data?.strokes;
  const meaning = info ? meaningsIn(info, settings.uiLang) : [];
  const radNode = strokes ? radicalNode(strokes.tree) : undefined;
  const rad = info?.radical ? radicalByNumber(info.radical) : null;
  const radName = radNode ? formName(radNode.e, radNode.o) : null;
  const highlight = active?.s;

  const status = row?.status;
  const addToReview = async () => {
    await addKanjiToReview(ch, { meaning: meaning.slice(0, 3).join('; '), writing: settings.kanjiWriting });
    toast(t('kanji.added'));
  };
  const known = async () => {
    await markKanjiKnown(ch);
    toast(t('kanji.markedKnown'));
  };

  const myWordList = useMemo(() => myWords ?? [], [myWords]);

  if (error) {
    return (
      <>
        <TopBar title={ch} back />
        <main className="content">
          <div className="notice warn">{t('word.lookupError')}</div>
        </main>
      </>
    );
  }
  if (!data) {
    return (
      <>
        <TopBar title={ch} back />
        <main className="content">
          <Spinner />
        </main>
      </>
    );
  }
  if (!info && !strokes) {
    return (
      <>
        <TopBar title={ch} back />
        <main className="content">
          <div className="card">
            <Empty glyph={ch || '？'} title={t('kanji.notFound')} />
          </div>
        </main>
      </>
    );
  }

  return (
    <>
      <TopBar title={t('kanji.title', { k: ch })} back />
      <main className="content stack kanji-page">
        <section className="card kanji-hero">
          {strokes ? (
            <StrokeOrder
              strokes={strokes.strokes}
              numbers={strokes.numbers}
              size={210}
              run={run}
              upTo={step ?? undefined}
              showNumbers={numbers}
              highlight={highlight}
              label={t('kanji.strokeOrder', { k: ch })}
            />
          ) : (
            <div className="kanji-big" lang="ja">
              {ch}
            </div>
          )}
          <div className="kanji-hero-side">
            {meaning.length > 0 && <div className="kanji-meaning">{meaning.slice(0, 4).join(', ')}</div>}
            {info && <KanjiBadges info={info} />}
            {strokes && (
              <div className="row wrap">
                <button
                  className="btn small"
                  onClick={() => {
                    setStep(null);
                    setRun((r) => r + 1);
                  }}
                >
                  {t('kanji.replay')}
                </button>
                <button className="btn small" onClick={() => setStep((s) => (s === null ? 1 : Math.min(strokes.strokes.length, s + 1)))}>
                  {step === null ? t('kanji.stepByStep') : t('kanji.nextStroke', { n: step, total: strokes.strokes.length })}
                </button>
                {step !== null && step > 1 && (
                  <button className="btn small ghost" onClick={() => setStep((s) => Math.max(1, (s ?? 1) - 1))} aria-label={t('kanji.prevStroke')}>
                    ‹
                  </button>
                )}
                <button className={`btn small ghost ${numbers ? 'on' : ''}`} aria-pressed={numbers} onClick={() => setNumbers((n) => !n)}>
                  {t('kanji.numbers')}
                </button>
              </div>
            )}
          </div>
        </section>

        <div className="row wrap">
          {status === 'learning' ? (
            <button className="btn" disabled>
              <Icon name="check" /> {t('kanji.inReview')}
            </button>
          ) : (
            <button className="btn primary" onClick={addToReview}>
              <Icon name="plus" /> {t('kanji.addToReview')}
            </button>
          )}
          {status === 'known' ? (
            <button className="btn" onClick={() => setKanjiStatus(ch, 'learning')}>
              {t('kanji.studyAgain')}
            </button>
          ) : (
            <button className="btn" onClick={known}>
              {t('kanji.iKnowIt')}
            </button>
          )}
          {strokes && (
            <button className="btn" onClick={() => setPractice('trace')}>
              {t('kanji.practice')}
            </button>
          )}
        </div>
        {status === 'learning' && settings.kanjiWriting && <p className="small muted">{t('kanji.writingCardNote')}</p>}

        {info && (
          <section>
            <div className="section-title">{t('kanji.readings')}</div>
            <div className="card">
              <KanjiReadings info={info} names />
              {info.on.length === 0 && info.kun.length === 0 && <p className="small muted">—</p>}
            </div>
          </section>
        )}

        {(rad || radNode) && (
          <section>
            <div className="section-title">{t('kanji.radical')}</div>
            <div className="card row">
              <span className="component-char" lang="ja">
                {radNode?.e ?? rad?.ch}
              </span>
              <div className="grow">
                <div>
                  {(radName?.name ?? rad?.name) && <b lang="ja">{radName?.name ?? rad?.name} </b>}
                  {rad && <span className="muted small">{t('kanji.radicalN', { n: info?.radical })}</span>}
                </div>
                <div className="small muted">{t('kanji.radicalHint')}</div>
              </div>
              {rad && rad.ch !== ch && (
                <Link className="icon-link" to={`/k/${encodeURIComponent(rad.ch)}`} aria-label={t('kanji.open', { k: rad.ch })}>
                  ›
                </Link>
              )}
            </div>
          </section>
        )}

        {strokes && (
          <section>
            <div className="section-title">{t('kanji.components')}</div>
            <div className="card">
              <p className="small muted" style={{ marginTop: 0 }}>
                {t('kanji.componentsHint')}
              </p>
              <ComponentTree tree={strokes.tree} active={active} onSelect={setActive} />
            </div>
          </section>
        )}

        {info && (info.oldForms.length > 0 || info.newForms.length > 0 || info.variants.length > 0) && (
          <section>
            <div className="section-title">{t('kanji.forms')}</div>
            <div className="card stack" style={{ gap: 8 }}>
              {info.newForms.length > 0 && <FormsRow label={t('kanji.newForm')} chars={info.newForms} note={t('kanji.isOldForm')} />}
              {info.oldForms.length > 0 && <FormsRow label={t('kanji.oldForm')} chars={info.oldForms} />}
              {info.variants.length > 0 && <FormsRow label={t('kanji.variants')} chars={info.variants} />}
            </div>
          </section>
        )}

        {myWordList.length > 0 && (
          <section>
            <div className="section-title">{t('kanji.yourWords')}</div>
            <div className="list">
              {myWordList.map((w) => (
                <button key={w.id} onClick={() => setEntry({ word: w.lemma, reading: w.reading })}>
                  <span className="jp word-cell" lang="ja">
                    {w.lemma}
                  </span>
                  <span className="grow">
                    <span className="small muted" lang="ja">
                      {w.reading}
                    </span>
                    <span className="ellipsis small">{w.gloss}</span>
                  </span>
                  <span className={`badge ${w.status}`}>{t(`word.status.${w.status}`)}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {data.extras.words.length > 0 && (
          <section>
            <div className="section-title">{t('kanji.words')}</div>
            <div className="list">
              {data.extras.words.map((w) => {
                const st = wordStatus?.get(w.word);
                return (
                  <button key={w.word + w.reading} onClick={() => setEntry({ word: w.word, reading: w.reading })}>
                    <span className="jp word-cell" lang="ja">
                      {w.word}
                    </span>
                    <span className="grow">
                      <span className="small muted" lang="ja">
                        {w.reading}
                      </span>
                      <span className="ellipsis small">{w.gloss}</span>
                    </span>
                    {st && <span className={`badge ${st}`}>{t(`word.status.${st}`)}</span>}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {data.extras.containing.length > 0 && (
          <section>
            <div className="section-title">{t('kanji.containing', { k: ch })}</div>
            <div className="kanji-tiles">
              {data.extras.containing.map((c) => (
                <Link key={c} to={`/k/${encodeURIComponent(c)}`} className="kanji-tile" lang="ja">
                  {c}
                </Link>
              ))}
            </div>
          </section>
        )}
      </main>

      <Sheet open={practice !== null} onClose={() => setPractice(null)} title={t('practice.title')}>
        {strokes && practice && (
          <div className="stack" style={{ alignItems: 'center' }}>
            <Segmented
              value={practice}
              onChange={setPractice}
              options={[
                { value: 'trace', label: t('practice.trace') },
                { value: 'memory', label: t('practice.memory') },
              ]}
            />
            {practice === 'memory' && meaning.length > 0 && <div className="small muted">{meaning.slice(0, 3).join(', ')}</div>}
            <WritingPad strokes={strokes.strokes} mode={practice} />
          </div>
        )}
      </Sheet>

      {entry && <WordEntrySheet word={entry.word} reading={entry.reading} onClose={() => setEntry(null)} />}
    </>
  );
}

function FormsRow({ label, chars, note }: { label: string; chars: string[]; note?: string }) {
  return (
    <div className="row">
      <span className="small muted" style={{ minWidth: 92 }}>
        {label}
      </span>
      <span className="row wrap">
        {chars.map((c) => (
          <Link key={c} to={`/k/${encodeURIComponent(c)}`} className="kanji-tile small" lang="ja">
            {c}
          </Link>
        ))}
      </span>
      {note && <span className="small muted">{note}</span>}
    </div>
  );
}
