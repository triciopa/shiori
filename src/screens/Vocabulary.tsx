import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import KanjiBrowser from '../components/KanjiBrowser';
import { KanjiBreakdown } from '../components/KanjiParts';
import { ConfirmSheet, Empty, Segmented, Sheet, TopBar, useToast } from '../components/ui';
import { speak } from '../components/WordSheet';
import { db, type SrsCard, type Word } from '../db/db';
import { addWordToReview, deleteCard, forgetWord, setWordStatus } from '../db/repo';

type Tab = 'words' | 'phrases' | 'kanji';
type Filter = 'all' | 'learning' | 'known';

export default function Vocabulary() {
  const { t } = useTranslation();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('words');
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [word, setWord] = useState<Word | null>(null);
  const [phrase, setPhrase] = useState<SrsCard | null>(null);
  const [confirm, setConfirm] = useState<'word' | 'phrase' | null>(null);
  const words = useLiveQuery(() => db.words.orderBy('updatedAt').reverse().toArray(), []);
  const phrases = useLiveQuery(() => db.cards.where('kind').equals('phrase').reverse().sortBy('createdAt'), []);
  const kanjiCount = useLiveQuery(() => db.kanji.count(), []);

  const q = query.trim().toLowerCase();
  const shownWords = useMemo(
    () =>
      (words ?? []).filter(
        (w) => (filter === 'all' || w.status === filter) && (!q || w.lemma.includes(q) || w.reading.includes(q) || w.gloss.toLowerCase().includes(q)),
      ),
    [words, filter, q],
  );
  const shownPhrases = useMemo(
    () => (phrases ?? []).filter((p) => !q || p.front.includes(q) || p.back.toLowerCase().includes(q)),
    [phrases, q],
  );

  return (
    <>
      <TopBar title={t('vocab.title')} />
      <main className="content stack">
        <Segmented<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'words', label: t('vocab.words', { count: words?.length ?? 0 }) },
            { value: 'phrases', label: t('vocab.phrases', { count: phrases?.length ?? 0 }) },
            { value: 'kanji', label: t('vocab.kanji', { count: kanjiCount ?? 0 }) },
          ]}
        />
        <input
          className="input"
          type="search"
          placeholder={tab === 'kanji' ? t('vocab.kanjiSearch') : t('vocab.search')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {tab === 'kanji' && <KanjiBrowser query={query} />}
        {tab === 'words' && (
          <>
            <div className="chips">
              {(['all', 'learning', 'known'] as Filter[]).map((f) => (
                <button key={f} className={`chip ${filter === f ? 'on' : ''}`} onClick={() => setFilter(f)}>
                  {t(`vocab.filter.${f}`)}
                </button>
              ))}
            </div>
            {words && shownWords.length === 0 && (
              <div className="card">
                <Empty glyph="語" title={t('vocab.emptyWords')}>
                  <p className="small">{t('vocab.emptyWordsBody')}</p>
                </Empty>
              </div>
            )}
            {shownWords.length > 0 && (
              <div className="list">
                {shownWords.map((w) => (
                  <button key={w.id} onClick={() => setWord(w)}>
                    <div className="grow">
                      <div className="row">
                        <span className="jp" style={{ fontSize: 20 }}>
                          {w.lemma}
                        </span>
                        {w.reading && w.reading !== w.lemma && <span className="muted small">{w.reading}</span>}
                      </div>
                      <div className="small muted ellipsis">{w.gloss}</div>
                    </div>
                    <span className={`badge ${w.status}`}>{t(`word.status.${w.status}`)}</span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
        {tab === 'phrases' && (
          <>
            {phrases && shownPhrases.length === 0 && (
              <div className="card">
                <Empty glyph="句" title={t('vocab.emptyPhrases')}>
                  <p className="small">{t('vocab.emptyPhrasesBody')}</p>
                </Empty>
              </div>
            )}
            {shownPhrases.length > 0 && (
              <div className="list">
                {shownPhrases.map((p) => (
                  <button key={p.id} onClick={() => setPhrase(p)}>
                    <div className="grow">
                      <div className="jp" style={{ fontSize: 17 }}>
                        {p.front}
                      </div>
                      <div className="small muted">{p.back}</div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </main>

      <Sheet open={!!word} onClose={() => setWord(null)}>
        {word && (
          <div className="stack">
            <div className="word-head">
              <span className="word">{word.lemma}</span>
              {word.reading && <span className="reading">{word.reading}</span>}
              <button className="icon-btn" aria-label={t('word.listen')} onClick={() => speak(word.lemma)}>
                ♪
              </button>
            </div>
            <div>{word.gloss || '—'}</div>
            {word.sentence && <div className="sentence-box">{word.sentence}</div>}
            <KanjiBreakdown word={word.lemma} onOpen={() => setWord(null)} />
            <div className="row wrap">
              {word.status === 'learning' ? (
                <button
                  className="btn"
                  onClick={async () => {
                    await setWordStatus(word.id!, 'known');
                    setWord(null);
                    toast(t('word.markedKnown'));
                  }}
                >
                  {t('word.iKnowIt')}
                </button>
              ) : (
                <button
                  className="btn primary"
                  onClick={async () => {
                    await addWordToReview({ lemma: word.lemma, reading: word.reading, gloss: word.gloss, sentence: word.sentence, pageId: word.pageId });
                    setWord(null);
                    toast(t('word.added'));
                  }}
                >
                  {t('vocab.reviewAgain')}
                </button>
              )}
              {word.pageId && (
                <Link className="btn" to={`/p/${word.pageId}`}>
                  {t('vocab.goToPage')}
                </Link>
              )}
              <button className="btn danger" onClick={() => setConfirm('word')}>
                {t('common.delete')}
              </button>
            </div>
          </div>
        )}
      </Sheet>

      <Sheet open={!!phrase} onClose={() => setPhrase(null)}>
        {phrase && (
          <div className="stack">
            <div className="sentence-box">{phrase.front}</div>
            <div>{phrase.back || '—'}</div>
            <div className="row wrap">
              <button className="btn" onClick={() => speak(phrase.front)}>
                {t('word.listen')}
              </button>
              {phrase.pageId && (
                <Link className="btn" to={`/p/${phrase.pageId}`}>
                  {t('vocab.goToPage')}
                </Link>
              )}
              <button className="btn danger" onClick={() => setConfirm('phrase')}>
                {t('common.delete')}
              </button>
            </div>
          </div>
        )}
      </Sheet>

      <ConfirmSheet
        open={confirm !== null}
        title={t('vocab.deleteTitle')}
        message={t('vocab.deleteBody')}
        confirmLabel={t('common.delete')}
        danger
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          if (confirm === 'word' && word) await forgetWord(word.id!);
          if (confirm === 'phrase' && phrase) await deleteCard(phrase.id!);
          setWord(null);
          setPhrase(null);
        }}
      />
    </>
  );
}
