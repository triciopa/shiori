import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { SrsCard } from '../db/db';
import { buildCompose, type ComposePart } from '../kanji/compose';
import { getStrokes, lookupKanji, meaningsIn, type KanjiInfo, type KanjiStrokes } from '../kanji/data';
import { suggestedGrade } from '../kanji/match';
import { useSettings } from '../lib/settings';
import { Rating, type Grade } from '../srs/scheduler';
import { KanjiBadges, KanjiBreakdown, KanjiReadings } from './KanjiParts';
import StrokeOrder from './StrokeOrder';
import { Spinner } from './ui';
import WritingPad from './WritingPad';

function useKanji(ch: string) {
  const [data, setData] = useState<{ info: KanjiInfo | null; strokes: KanjiStrokes | null } | null>(null);
  useEffect(() => {
    let alive = true;
    setData(null);
    Promise.all([lookupKanji(ch), getStrokes(ch)])
      .then(([info, strokes]) => alive && setData({ info, strokes }))
      .catch(() => alive && setData({ info: null, strokes: null }));
    return () => {
      alive = false;
    };
  }, [ch]);
  return data;
}

/** Kanji → meaning and readings. */
export function KanjiFace({ card, revealed }: { card: SrsCard; revealed: boolean }) {
  const { t } = useTranslation();
  const { uiLang } = useSettings();
  const data = useKanji(card.front);
  return (
    <>
      <div className="front kanji-front" lang="ja">
        {card.front}
      </div>
      {revealed && (
        <div className="stack" style={{ gap: 10, alignItems: 'center' }}>
          {data?.info ? (
            <>
              <div style={{ fontSize: 18 }}>{meaningsIn(data.info, uiLang).slice(0, 4).join(', ')}</div>
              <KanjiReadings info={data.info} />
              <KanjiBadges info={data.info} />
            </>
          ) : (
            <div style={{ fontSize: 17 }}>{card.back || '—'}</div>
          )}
          <Link to={`/k/${encodeURIComponent(card.front)}`} className="small">
            {t('review.seeKanji')}
          </Link>
        </div>
      )}
    </>
  );
}

/** Meaning and readings → write the kanji from memory, checked stroke by stroke. */
export function WriteFace({
  card,
  revealed,
  onFinish,
}: {
  card: SrsCard;
  revealed: boolean;
  onFinish: (suggested: Grade) => void;
}) {
  const { t } = useTranslation();
  const { uiLang } = useSettings();
  const data = useKanji(card.front);
  const [result, setResult] = useState<string | null>(null);
  useEffect(() => setResult(null), [card.id]);
  if (!data) return <Spinner />;
  const meaning = data.info ? meaningsIn(data.info, uiLang).slice(0, 4).join(', ') : card.back;
  return (
    <div className="stack" style={{ alignItems: 'center', gap: 10 }}>
      <div className="small muted">{t('review.writeHint')}</div>
      <div style={{ fontSize: 19 }}>{meaning || '—'}</div>
      {data.info && <KanjiReadings info={data.info} />}
      {!revealed && data.strokes && (
        <WritingPad
          key={card.id}
          strokes={data.strokes.strokes}
          mode="memory"
          size={260}
          onDone={(r) => {
            setResult(t('practice.done', { ok: r.firstTry, total: r.strokes, count: r.strokes }));
            onFinish(suggestedGrade(r.mistakes, r.hints, r.strokes));
          }}
        />
      )}
      {revealed && (
        <>
          {data.strokes ? (
            <StrokeOrder strokes={data.strokes.strokes} numbers={data.strokes.numbers} size={180} label={card.front} />
          ) : (
            <div className="front kanji-front" lang="ja">
              {card.front}
            </div>
          )}
          {result && <div className="small">{result}</div>}
          <Link to={`/k/${encodeURIComponent(card.front)}`} className="small">
            {t('review.seeKanji')}
          </Link>
        </>
      )}
      {!revealed && !data.strokes && (
        <button className="btn" onClick={() => onFinish(Rating.Again)}>
          {t('review.show')}
        </button>
      )}
    </div>
  );
}

/** Reading and meaning → pick the kanji of each place in the word. */
export function ComposeFace({
  card,
  revealed,
  onFinish,
}: {
  card: SrsCard;
  revealed: boolean;
  onFinish: (suggested: Grade) => void;
}) {
  const { t } = useTranslation();
  const [parts, setParts] = useState<ComposePart[] | null>(null);
  const [picked, setPicked] = useState<Record<number, string>>({});
  const [missed, setMissed] = useState(false);

  useEffect(() => {
    let alive = true;
    setParts(null);
    setPicked({});
    setMissed(false);
    buildCompose(card.front)
      .then((p) => alive && setParts(p))
      .catch(() => alive && setParts([{ text: card.front }]));
    return () => {
      alive = false;
    };
  }, [card.id, card.front]);

  if (!parts) return <Spinner />;
  const slots = parts.map((p, i) => ('slot' in p ? i : -1)).filter((i) => i >= 0);
  const current = slots.find((i) => !(i in picked));

  const choose = (i: number, ch: string) => {
    const part = parts[i];
    if (!('slot' in part) || revealed) return;
    const wrong = ch !== part.slot.answer;
    const next = { ...picked, [i]: ch };
    setPicked(next);
    if (wrong) setMissed(true);
    if (slots.every((s) => s in next)) onFinish(missed || wrong ? Rating.Again : Rating.Good);
  };

  return (
    <div className="stack" style={{ alignItems: 'center', gap: 12 }}>
      <div className="small muted">{t('review.composeHint')}</div>
      <div className="jp" style={{ fontSize: 22 }} lang="ja">
        {card.reading}
      </div>
      <div style={{ fontSize: 17 }}>{card.back || '—'}</div>
      <div className="compose-word" lang="ja">
        {parts.map((p, i) =>
          'slot' in p ? (
            <span
              key={i}
              className={`compose-slot ${i === current && !revealed ? 'current' : ''} ${
                i in picked ? (picked[i] === p.slot.answer ? 'right' : 'wrong') : revealed ? 'shown' : ''
              }`}
            >
              {i in picked ? picked[i] : revealed ? p.slot.answer : '？'}
              {i in picked && picked[i] !== p.slot.answer && <small>{p.slot.answer}</small>}
            </span>
          ) : (
            <span key={i}>{p.text}</span>
          ),
        )}
      </div>
      {!revealed && current !== undefined && 'slot' in parts[current] && (
        <div className="compose-options" role="group" aria-label={t('review.composeHint')}>
          {(parts[current] as { slot: { options: string[] } }).slot.options.map((o) => (
            <button key={o} className="kanji-option" lang="ja" onClick={() => choose(current, o)}>
              {o}
            </button>
          ))}
        </div>
      )}
      {revealed && <KanjiBreakdown word={card.front} />}
    </div>
  );
}
