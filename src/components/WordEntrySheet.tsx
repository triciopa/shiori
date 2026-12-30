import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { db } from '../db/db';
import { addWordToReview, markWordKnown, wordKey } from '../db/repo';
import { lookup, type DictEntry } from '../dict/lookup';
import { toHiragana } from '../lib/kana';
import { KanjiBreakdown } from './KanjiParts';
import { Icon, Sheet, Spinner, useToast } from './ui';
import { speak } from './WordSheet';

/** A dictionary word outside the reader (from a kanji page): meanings, its kanji, add to review. */
export default function WordEntrySheet({ word, reading, onClose }: { word: string; reading: string; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [entries, setEntries] = useState<DictEntry[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let alive = true;
    lookup(word)
      .then((r) => {
        if (!alive) return;
        const rd = toHiragana(reading);
        // the entry with this reading first
        setEntries([...r].sort((a, b) => Number(!b.readings.some((x) => toHiragana(x) === rd)) - Number(!a.readings.some((x) => toHiragana(x) === rd))));
      })
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, [word, reading]);

  const head = entries?.[0];
  const gloss = head ? head.senses.slice(0, 3).map((s) => s.text).join('; ') : '';
  const lemma = word;
  const rd = reading || (head?.readings[0] ?? '');
  const saved = useLiveQuery(() => db.words.where('key').equals(wordKey(lemma, rd)).first(), [lemma, rd]);
  const input = { lemma, reading: rd, gloss };

  return (
    <Sheet open onClose={onClose}>
      <div className="stack" style={{ gap: 14 }}>
        <div className="word-head">
          <span className="word" lang="ja">
            {word}
          </span>
          {rd && rd !== word && (
            <span className="reading" lang="ja">
              {rd}
            </span>
          )}
          <button className="icon-btn" aria-label={t('word.listen')} onClick={() => speak(word)}>
            <Icon name="speaker" />
          </button>
          {saved && <span className={`badge ${saved.status}`}>{t(`word.status.${saved.status}`)}</span>}
        </div>
        {!entries && !error && <Spinner />}
        {error && <div className="notice error">{t('word.lookupError')}</div>}
        {entries?.slice(0, 2).map((e) => (
          <div className="entry" key={e.hw}>
            <div className="hw">
              {e.display}
              {e.alt && <span className="muted">（{e.alt}）</span>}
              <span className="muted small"> · {e.readings.join('・')}</span>
            </div>
            <ol>
              {e.senses.map((s, i) => (
                <li key={i}>
                  <span className="pos">{s.pos}</span>
                  {s.text}
                </li>
              ))}
            </ol>
          </div>
        ))}
        <KanjiBreakdown word={word} onOpen={onClose} />
        <div className="row wrap">
          {saved?.status === 'learning' ? (
            <button className="btn" disabled>
              <Icon name="check" /> {t('word.inReview')}
            </button>
          ) : (
            <button
              className="btn primary"
              disabled={!head}
              onClick={async () => {
                await addWordToReview(input);
                toast(t('word.added'));
              }}
            >
              <Icon name="plus" /> {t('word.addToReview')}
            </button>
          )}
          {saved?.status !== 'known' && (
            <button
              className="btn"
              disabled={!head}
              onClick={async () => {
                await markWordKnown(input);
                toast(t('word.markedKnown'));
              }}
            >
              {t('word.iKnowIt')}
            </button>
          )}
        </div>
      </div>
    </Sheet>
  );
}
