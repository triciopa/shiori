import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { HighlightColor, Page, WordStatus } from '../db/db';
import { addHighlight, addPhraseCard, addWordToReview, markWordKnown, removeHighlightsIn, type WordInput } from '../db/repo';
import { lookupAt, lookupKanji, type DictEntry, type KanjiInfo, type LookupCandidate } from '../dict/lookup';
import { isKanji, toHiragana } from '../lib/kana';
import { useSettings } from '../lib/settings';
import { splitSentences } from '../lib/text';
import { cachedTranslation, translate } from '../translate/client';
import { errorMessageKey } from '../screens/Capture';
import { Icon, Sheet, Spinner, useToast } from './ui';

const COLORS: HighlightColor[] = ['y', 'p', 'b', 'g'];

export function speak(text: string): void {
  try {
    const synth = window.speechSynthesis;
    if (!synth) return;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ja-JP';
    const voice = synth.getVoices().find((v) => v.lang.replace('_', '-').startsWith('ja'));
    if (voice) u.voice = voice;
    u.rate = 0.9;
    synth.speak(u);
  } catch {
    /* speech not available */
  }
}

interface Props {
  page: Page;
  index: number | null;
  statusOf: (lemma: string) => WordStatus | undefined;
  onClose: () => void;
  onSelect: (range: { start: number; end: number } | null) => void;
}

export default function WordSheet({ page, index, statusOf, onClose, onSelect }: Props) {
  const { t } = useTranslation();
  const settings = useSettings();
  const toast = useToast();
  const words = page.words ?? [];
  const w = index !== null ? words[index] : undefined;
  const [cands, setCands] = useState<LookupCandidate[] | null>(null);
  const [active, setActive] = useState(0);
  const [lookupError, setLookupError] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [kanji, setKanji] = useState<KanjiInfo | null>(null);
  const [senseTr, setSenseTr] = useState<Record<string, string>>({});
  const [sentenceTr, setSentenceTr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const cand = cands?.[active];
  const span = cand?.span ?? 1;
  const selStart = w?.start ?? 0;
  const selEnd = w && index !== null ? (words[index + span - 1]?.end ?? w.end) : 0;

  const sentence = useMemo(() => {
    if (!w) return null;
    const r = splitSentences(page.text).find((s) => s.start <= w.start && w.start < s.end);
    return r ?? null;
  }, [page.text, w]);
  const sentenceText = sentence ? page.text.slice(sentence.start, sentence.end).trim() : '';

  useEffect(() => {
    setCands(null);
    setActive(0);
    setLookupError(false);
    setShowAll(false);
    setKanji(null);
    setSenseTr({});
    setNotice(null);
    setSentenceTr(null);
    if (!w || index === null) return;
    let cancelled = false;
    lookupAt(words, index)
      .then((c) => {
        if (!cancelled) setCands(c);
      })
      .catch(() => !cancelled && setLookupError(true));
    if (sentenceText) cachedTranslation(sentenceText, settings.uiLang).then((tr) => !cancelled && tr && setSentenceTr(tr));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, page.id]);

  useEffect(() => {
    if (w) onSelect({ start: selStart, end: selEnd });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selStart, selEnd]);

  const entries: DictEntry[] = cand?.entries ?? [];
  const shown = showAll ? entries : entries.slice(0, 2);

  useEffect(() => {
    if (!settings.translateMeanings || settings.uiLang === 'en' || !shown.length) return;
    const texts = shown.flatMap((e) => e.senses.map((s) => s.text)).filter((x) => !senseTr[x]);
    if (!texts.length) return;
    translate(texts, settings.uiLang, 'en')
      .then((tr) => setSenseTr((prev) => ({ ...prev, ...Object.fromEntries(texts.map((x, i) => [x, tr[i]])) })))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cand, showAll, settings.translateMeanings, settings.uiLang]);

  if (!w || index === null) return null;

  const head = entries[0];
  // The headword shown is what gets saved: the dictionary form, or the compound that was found.
  const lemma = cand?.key ?? w.lemma;
  const reading = head?.readings[0] ? toHiragana(head.readings[0]) : w.lemma === w.surface ? w.reading : '';
  const status = statusOf(lemma);
  const displayWord = span > 1 ? (cand?.key ?? w.surface) : w.surface;
  const kanjiChars = [...new Set([...displayWord, ...lemma].filter(isKanji))];

  const wordInput = (): WordInput => {
    const ctxStart = sentence ? selStart - sentence.start - (page.text.slice(sentence.start, sentence.end).length - page.text.slice(sentence.start, sentence.end).trimStart().length) : undefined;
    return {
      lemma,
      reading,
      gloss: head ? head.senses.slice(0, 3).map((s) => s.text).join('; ') : '',
      pageId: page.id,
      sentence: sentenceText || undefined,
      contextStart: ctxStart,
      contextEnd: ctxStart !== undefined ? ctxStart + (selEnd - selStart) : undefined,
      contextTranslation: sentenceTr ?? undefined,
    };
  };

  async function run(name: string, fn: () => Promise<void>) {
    setBusy(name);
    setNotice(null);
    try {
      await fn();
    } catch (e) {
      setNotice(t(errorMessageKey(e)));
    } finally {
      setBusy(null);
    }
  }

  const translateSentence = () =>
    run('sentence', async () => {
      const [tr] = await translate([sentenceText], settings.uiLang);
      setSentenceTr(tr);
    });

  const onKanji = async (ch: string) => {
    if (kanji?.ch === ch) return setKanji(null);
    setKanji(await lookupKanji(ch));
  };
  const kanjiMeanings = (k: KanjiInfo) => {
    const local = settings.uiLang === 'en' ? [] : k.meanings[settings.uiLang];
    return (local.length ? local : k.meanings.en).join(', ');
  };

  return (
    <Sheet open onClose={onClose}>
      <div className="stack" style={{ gap: 14 }}>
        <div className="word-head">
          <span className="word" lang="ja">
            {displayWord}
          </span>
          {reading && reading !== displayWord && <span className="reading">{reading}</span>}
          <button className="icon-btn" aria-label={t('word.listen')} onClick={() => speak(displayWord)}>
            <Icon name="speaker" />
          </button>
          {status && <span className={`badge ${status}`}>{t(`word.status.${status}`)}</span>}
        </div>
        {w.lemma !== w.surface && span === 1 && (
          <div className="small muted">
            {t('word.dictionaryForm')}: <span className="jp">{w.lemma}</span>
          </div>
        )}

        {cands && cands.length > 1 && (
          <div className="chips">
            {cands.map((c, i) => (
              <button key={c.key} className={`chip jp ${i === active ? 'on' : ''}`} onClick={() => setActive(i)}>
                {c.key}
              </button>
            ))}
          </div>
        )}

        <div>
          {!cands && !lookupError && (
            <div className="row">
              <Spinner /> <span className="muted">{t('word.searching')}</span>
            </div>
          )}
          {lookupError && <div className="notice error">{t('word.lookupError')}</div>}
          {cands && entries.length === 0 && (
            <div className="muted">
              {t('word.notFound')}{' '}
              <a href={`https://jisho.org/search/${encodeURIComponent(displayWord)}`} target="_blank" rel="noreferrer">
                Jisho
              </a>
            </div>
          )}
          {shown.map((e) => (
            <div className="entry" key={e.hw}>
              <div className="hw">
                {e.display}
                {e.alt && <span className="muted">（{e.alt}）</span>}
                {e.variants.length > 0 && <span className="muted small"> · {e.variants.join('・')}</span>}
                <span className="muted small"> · {e.readings.join('・')}</span>
              </div>
              <ol>
                {e.senses.map((s, i) => (
                  <li key={i}>
                    <span className="pos">{s.pos}</span>
                    {s.text}
                    {senseTr[s.text] && <span className="tr">{senseTr[s.text]}</span>}
                  </li>
                ))}
              </ol>
            </div>
          ))}
          {entries.length > 2 && !showAll && (
            <button className="btn small ghost" onClick={() => setShowAll(true)}>
              {t('word.moreEntries', { count: entries.length - 2 })}
            </button>
          )}
          {settings.translateMeanings && settings.uiLang !== 'en' && shown.length > 0 && <div className="small muted">{t('word.machineTranslated')}</div>}
        </div>

        <div className="row wrap">
          {status === 'learning' ? (
            <button className="btn" disabled>
              <Icon name="check" /> {t('word.inReview')}
            </button>
          ) : (
            <button
              className="btn primary"
              disabled={busy !== null}
              onClick={() =>
                run('add', async () => {
                  await addWordToReview(wordInput());
                  toast(t('word.added'));
                })
              }
            >
              <Icon name="plus" /> {t('word.addToReview')}
            </button>
          )}
          {status !== 'known' && (
            <button
              className="btn"
              disabled={busy !== null}
              onClick={() =>
                run('known', async () => {
                  await markWordKnown(wordInput());
                  toast(t('word.markedKnown'));
                })
              }
            >
              {t('word.iKnowIt')}
            </button>
          )}
        </div>

        <div className="row wrap" aria-label={t('word.highlight')}>
          <span className="small muted">{t('word.highlight')}</span>
          {COLORS.map((c) => (
            <button
              key={c}
              className="color-dot"
              style={{ background: `var(--hl-${c})` }}
              aria-label={t(`highlight.${c}`)}
              onClick={() => run('hl', () => addHighlight({ pageId: page.id!, start: selStart, end: selEnd, color: c }).then(() => undefined))}
            />
          ))}
          <button className="btn small ghost" onClick={() => run('hl', () => removeHighlightsIn(page.id!, selStart, selEnd))}>
            {t('word.clearHighlight')}
          </button>
        </div>

        {kanjiChars.length > 0 && (
          <div className="stack" style={{ gap: 8 }}>
            <div className="small muted">{t('word.kanji')}</div>
            <div className="kanji-grid">
              {kanjiChars.map((ch) => (
                <button key={ch} className={`kanji-chip ${kanji?.ch === ch ? 'on' : ''}`} onClick={() => onKanji(ch)}>
                  {ch}
                </button>
              ))}
            </div>
            {kanji && (
              <div className="card tight small">
                <div>
                  <b>{kanjiMeanings(kanji)}</b>
                </div>
                {kanji.on.length > 0 && (
                  <div>
                    {t('word.on')}: <span className="jp">{kanji.on.join('、')}</span>
                  </div>
                )}
                {kanji.kun.length > 0 && (
                  <div>
                    {t('word.kun')}: <span className="jp">{kanji.kun.join('、')}</span>
                  </div>
                )}
                <div className="muted">
                  {t('word.strokes', { count: kanji.strokes })}
                  {kanji.grade >= 1 && kanji.grade <= 6 && ` · ${t('word.grade', { n: kanji.grade })}`}
                  {kanji.grade === 8 && ` · ${t('word.joyo')}`}
                  {kanji.grade >= 9 && ` · ${t('word.jinmeiyo')}`}
                  {kanji.jlpt > 0 && ` · ${t('word.jlpt', { n: kanji.jlpt })}`}
                </div>
                <Link className="btn small" to={`/k/${encodeURIComponent(kanji.ch)}`} style={{ marginTop: 8 }} onClick={onClose}>
                  {t('word.openKanji', { k: kanji.ch })} ›
                </Link>
              </div>
            )}
          </div>
        )}

        {sentenceText && (
          <div className="stack" style={{ gap: 8 }}>
            <div className="row between">
              <span className="small muted">{t('word.sentence')}</span>
              <button className="icon-btn" aria-label={t('word.listen')} onClick={() => speak(sentenceText)}>
                <Icon name="speaker" />
              </button>
            </div>
            <div className="sentence-box" lang="ja">
              {sentenceText}
            </div>
            {sentenceTr && <div style={{ color: 'var(--indigo)' }}>{sentenceTr}</div>}
            <div className="row wrap">
              {!sentenceTr && (
                <button className="btn small" disabled={busy !== null} onClick={translateSentence}>
                  {busy === 'sentence' ? t('word.translating') : t('word.translateSentence')}
                </button>
              )}
              <button
                className="btn small"
                disabled={busy !== null}
                onClick={() =>
                  run('phrase', async () => {
                    let tr = sentenceTr;
                    if (!tr) {
                      try {
                        tr = (await translate([sentenceText], settings.uiLang))[0];
                        setSentenceTr(tr);
                      } catch {
                        tr = '';
                      }
                    }
                    await addPhraseCard({ text: sentenceText, translation: tr ?? '', pageId: page.id });
                    toast(t('word.phraseAdded'));
                  })
                }
              >
                {t('word.addPhrase')}
              </button>
              <button
                className="btn small ghost"
                onClick={() =>
                  sentence && run('hl', () => addHighlight({ pageId: page.id!, start: sentence.start, end: sentence.end, color: 'b' }).then(() => undefined))
                }
              >
                {t('word.highlightSentence')}
              </button>
            </div>
          </div>
        )}
        {notice && <div className="notice error">{notice}</div>}
      </div>
    </Sheet>
  );
}
