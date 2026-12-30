import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { KanjiBreakdown } from '../components/KanjiParts';
import { ComposeFace, KanjiFace, WriteFace } from '../components/ReviewKanji';
import { Empty, Icon, Spinner, TopBar } from '../components/ui';
import { speak } from '../components/WordSheet';
import { db, type SrsCard } from '../db/db';
import { gradeAndLog, reviewQueue } from '../db/repo';
import { useSettings } from '../lib/settings';
import { formatInterval, GRADES, previewDue, Rating, type Grade } from '../srs/scheduler';

const GRADE_KEYS: Record<number, string> = {
  [Rating.Again]: 'again',
  [Rating.Hard]: 'hard',
  [Rating.Good]: 'good',
  [Rating.Easy]: 'easy',
};

function Context({ card }: { card: SrsCard }) {
  if (!card.context) return null;
  const s = card.contextStart;
  const e = card.contextEnd;
  if (s === undefined || e === undefined || s < 0 || e > card.context.length || s >= e) {
    return <div className="context">{card.context}</div>;
  }
  return (
    <div className="context" lang="ja">
      {card.context.slice(0, s)}
      <b>{card.context.slice(s, e)}</b>
      {card.context.slice(e)}
    </div>
  );
}

export default function Review() {
  const { t, i18n } = useTranslation();
  const settings = useSettings();
  const [queue, setQueue] = useState<SrsCard[] | null>(null);
  const [counts, setCounts] = useState({ fresh: 0, due: 0 });
  const [revealed, setRevealed] = useState(false);
  /** grade suggested by a writing or composition exercise */
  const [suggested, setSuggested] = useState<Grade | null>(null);
  const [done, setDone] = useState(0);
  const [nextDue, setNextDue] = useState<Date | null>(null);

  const load = useCallback(async () => {
    const now = new Date();
    const q = await reviewQueue(now, { newPerDay: settings.newPerDay, maxReviews: settings.maxReviews });
    setQueue(q.cards);
    setCounts({ fresh: q.newCount, due: q.dueCount });
    if (!q.cards.length) {
      const upcoming = await db.cards.where('due').above(now).filter((c) => !c.suspended).sortBy('due');
      setNextDue(upcoming[0]?.due ?? null);
    }
  }, [settings.newPerDay, settings.maxReviews]);

  useEffect(() => {
    load();
  }, [load]);

  const card = queue?.[0];

  const grade = useCallback(
    async (g: Grade) => {
      if (!card) return;
      await gradeAndLog(card.id!, g, new Date(), settings.retention, { composeOnGraduate: settings.composeCards });
      setRevealed(false);
      setSuggested(null);
      setDone((n) => n + 1);
      const rest = (queue ?? []).slice(1);
      if (rest.length) setQueue(rest);
      else await load();
    },
    [card, queue, settings.retention, settings.composeCards, load],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!card) return;
      if (!revealed && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault();
        setRevealed(true);
      } else if (revealed && ['1', '2', '3', '4'].includes(e.key)) {
        grade(GRADES[Number(e.key) - 1]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [card, revealed, grade]);

  const preview = card ? previewDue(card.fsrs, new Date(), settings.retention) : null;
  const finish = (g: Grade) => {
    setSuggested(g);
    setRevealed(true);
  };
  const exercise = card?.kind === 'kanji-write' || card?.kind === 'compose';

  return (
    <>
      <TopBar title={t('review.title')} />
      <main className="content stack">
        {queue === null && <Spinner />}
        {queue && !card && (
          <div className="card">
            <Empty glyph="済" title={done ? t('review.doneTitle', { count: done }) : t('review.emptyTitle')}>
              {nextDue && (
                <p className="small">{t('review.next', { when: formatInterval(new Date(), nextDue, i18n.language) })}</p>
              )}
              {!nextDue && !done && (
                <p className="small">
                  {t('review.emptyBody')} <Link to="/">{t('nav.library')}</Link>
                </p>
              )}
            </Empty>
          </div>
        )}
        {card && (
          <>
            <div className="row between small muted">
              <span>{t('review.counts', { fresh: counts.fresh, due: counts.due })}</span>
              <span>{t('review.left', { count: queue!.length })}</span>
            </div>
            <div className={`card review-card kind-${card.kind}`}>
              {card.kind === 'kanji' && <KanjiFace card={card} revealed={revealed} />}
              {card.kind === 'kanji-write' && <WriteFace card={card} revealed={revealed} onFinish={finish} />}
              {card.kind === 'compose' && <ComposeFace card={card} revealed={revealed} onFinish={finish} />}
              {card.kind === 'word' && (
                <>
                  <div className="front" lang="ja">
                    {card.front}
                  </div>
                  <Context card={card} />
                </>
              )}
              {card.kind === 'phrase' && (
                <div className="front phrase" lang="ja">
                  {card.front}
                </div>
              )}
              {revealed && (card.kind === 'word' || card.kind === 'phrase') && (
                <div className="stack" style={{ gap: 6 }}>
                  {card.kind === 'word' && card.reading && (
                    <div className="row" style={{ justifyContent: 'center' }}>
                      <span className="jp" style={{ fontSize: 22 }}>
                        {card.reading}
                      </span>
                      <button className="icon-btn" aria-label={t('word.listen')} onClick={() => speak(card.front)}>
                        <Icon name="speaker" />
                      </button>
                    </div>
                  )}
                  <div style={{ fontSize: 17 }}>{card.back || '—'}</div>
                  {card.kind === 'word' && card.contextTranslation && <div className="small muted">{card.contextTranslation}</div>}
                  {card.kind === 'word' && <KanjiBreakdown word={card.front} />}
                  {card.kind === 'phrase' && (
                    <button className="btn small ghost" onClick={() => speak(card.front)}>
                      <Icon name="speaker" size={18} /> {t('word.listen')}
                    </button>
                  )}
                </div>
              )}
            </div>
            {!revealed ? (
              <button className={`btn block big ${exercise ? 'ghost' : 'dark'}`} onClick={() => (exercise ? finish(Rating.Again) : setRevealed(true))}>
                {card.kind === 'kanji-write' ? t('review.dontRemember') : t('review.show')}
              </button>
            ) : (
              <div className="grades">
                {GRADES.map((g) => (
                  <button key={g} className={`${GRADE_KEYS[g]} ${suggested === g ? 'suggested' : ''}`} onClick={() => grade(g)}>
                    {t(`review.${GRADE_KEYS[g]}`)}
                    {preview && <small>{formatInterval(new Date(), preview[g], i18n.language)}</small>}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </main>
    </>
  );
}
