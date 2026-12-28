import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ReaderText } from '../components/ReaderText';
import { ConfirmSheet, Empty, Icon, Segmented, Sheet, Spinner, TopBar, useToast } from '../components/ui';
import WordSheet from '../components/WordSheet';
import { db, type WordStatus } from '../db/db';
import { deletePage, highlightsOf, markPageRead, neighbourPages, updatePageOrientation, updatePageText } from '../db/repo';
import { usePhotoUrl } from '../lib/hooks';
import { updateSettings, useSettings, type FuriganaMode } from '../lib/settings';
import { normalizeText } from '../lib/text';
import { tokenize } from '../nlp/client';
import { applyPrintedRuby } from '../nlp/printed';
import { errorMessageKey } from './Capture';
import type { Highlight } from '../db/db';

const NO_HIGHLIGHTS: Highlight[] = [];

export default function Reader() {
  const { id } = useParams();
  const pageId = Number(id);
  const { t } = useTranslation();
  const navigate = useNavigate();
  const toast = useToast();
  const settings = useSettings();
  // undefined while loading, null when the page does not exist.
  const page = useLiveQuery(
    async () => (Number.isFinite(pageId) ? ((await db.pages.get(pageId)) ?? null) : null),
    [pageId],
  );
  const material = useLiveQuery(() => (page ? db.materials.get(page.materialId) : undefined), [page?.materialId]);
  const highlights = useLiveQuery(() => (Number.isFinite(pageId) ? highlightsOf(pageId) : []), [pageId]) ?? NO_HIGHLIGHTS;
  const words = useLiveQuery(() => db.words.toArray(), []);
  const neighbours = useLiveQuery(() => (page ? neighbourPages(page) : undefined), [page?.id, page?.materialId]);
  const photoUrl = usePhotoUrl(page?.hasPhoto ? pageId : undefined);
  const [selected, setSelected] = useState<number | null>(null);
  const [selRange, setSelRange] = useState<{ start: number; end: number } | null>(null);
  const [panel, setPanel] = useState<'none' | 'view' | 'photo' | 'edit' | 'menu' | 'delete'>('none');
  const [draft, setDraft] = useState('');
  const [working, setWorking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (page?.id) markPageRead(page.id);
    setSelected(null);
    setSelRange(null);
    window.scrollTo(0, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page?.id]);

  // Pages saved without tokens (or after an import) get tokenized once.
  useEffect(() => {
    if (!page || page.words) return;
    let cancelled = false;
    setWorking(t('reader.preparing'));
    tokenize(page.text)
      .then(async (w) => {
        if (!cancelled) await db.pages.update(page.id!, { words: w });
      })
      .catch((e) => {
        if (!cancelled) setError(t(errorMessageKey(e)));
      })
      .finally(() => {
        if (!cancelled) setWorking(null);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page?.id, !!page?.words]);

  // Words as shown: printed furigana can join several tokens into one word.
  const shownPage = useMemo(
    () => (page?.words ? { ...page, words: applyPrintedRuby(page.words, page.rubies) } : page),
    [page],
  );

  const statusMap = useMemo(() => {
    const m = new Map<string, WordStatus>();
    for (const w of words ?? []) if (m.get(w.lemma) !== 'learning') m.set(w.lemma, w.status);
    return m;
  }, [words]);
  const statusOf = useCallback((lemma: string) => statusMap.get(lemma), [statusMap]);
  const onTap = useCallback((i: number) => setSelected(i), []);

  if (page === null) {
    return (
      <>
        <TopBar back="/" title="" />
        <main className="content">
          <Empty glyph="無" title={t('reader.notFound')} />
        </main>
      </>
    );
  }
  if (!page) return null;

  const vertical = settings.orientation === 'auto' ? page.orientation === 'v' : settings.orientation === 'v';

  async function saveEdit() {
    const text = normalizeText(draft);
    if (!text || !page) return;
    setPanel('none');
    setWorking(t('reader.saving'));
    try {
      const w = await tokenize(text);
      await updatePageText(page.id!, text, w);
      toast(t('reader.saved'));
    } catch (e) {
      setError(t(errorMessageKey(e)));
    } finally {
      setWorking(null);
    }
  }

  return (
    <>
      <TopBar
        back={`/m/${page.materialId}`}
        title={`${material?.title ?? ''} · ${t('library.pageN', { n: page.n })}`}
        right={
          <>
            <button className="icon-btn" aria-label={t('reader.view')} onClick={() => setPanel('view')}>
              <Icon name="aa" />
            </button>
            <button className="icon-btn" aria-label={t('common.more')} onClick={() => setPanel('menu')}>
              <Icon name="more" />
            </button>
          </>
        }
      />
      <main className="content">
        {error && <div className="notice error">{error}</div>}
        {working && (
          <div className="row" style={{ margin: '8px 0 16px' }}>
            <Spinner /> <span className="muted">{working}</span>
          </div>
        )}
        {shownPage?.words ? (
          <ReaderText
            text={page.text}
            words={shownPage.words}
            rubies={page.rubies}
            highlights={highlights}
            statusOf={statusOf}
            furigana={settings.furigana}
            vertical={vertical}
            scale={settings.fontScale}
            selected={selRange}
            onTap={onTap}
          />
        ) : (
          <div className="preview-text">{page.text}</div>
        )}
        <p className="small muted center" style={{ marginTop: 18 }}>
          {t('reader.tapHint')}
        </p>
        <div className="pager">
          {neighbours?.prev ? (
            <Link className="btn" to={`/p/${neighbours.prev.id}`} replace>
              ← {t('reader.prev')}
            </Link>
          ) : (
            <span className="btn" style={{ visibility: 'hidden' }} />
          )}
          {neighbours?.next ? (
            <Link className="btn" to={`/p/${neighbours.next.id}`} replace>
              {t('reader.next')} →
            </Link>
          ) : (
            <Link className="btn primary" to={`/capture?m=${page.materialId}`}>
              <Icon name="camera" size={18} /> {t('reader.nextPhoto')}
            </Link>
          )}
        </div>
      </main>

      {selected !== null && shownPage && (
        <WordSheet
          page={shownPage}
          index={selected}
          statusOf={statusOf}
          onSelect={setSelRange}
          onClose={() => {
            setSelected(null);
            setSelRange(null);
          }}
        />
      )}

      <Sheet open={panel === 'view'} onClose={() => setPanel('none')} title={t('reader.view')}>
        <div className="stack">
          <div className="field">
            <span>{t('settings.furigana')}</span>
            <Segmented<FuriganaMode>
              value={settings.furigana}
              onChange={(v) => updateSettings({ furigana: v })}
              options={[
                { value: 'all', label: t('settings.furiganaAll') },
                { value: 'new', label: t('settings.furiganaNew') },
                { value: 'none', label: t('settings.furiganaNone') },
              ]}
            />
          </div>
          <div className="field">
            <span>{t('settings.textSize')}</span>
            <input
              type="range"
              min={0.8}
              max={1.6}
              step={0.1}
              value={settings.fontScale}
              onChange={(e) => updateSettings({ fontScale: Number(e.target.value) })}
            />
          </div>
          <div className="field">
            <span>{t('reader.orientationOfPage')}</span>
            <Segmented
              value={page.orientation}
              onChange={(v) => updatePageOrientation(page.id!, v)}
              options={[
                { value: 'h', label: t('reader.horizontal') },
                { value: 'v', label: t('reader.vertical') },
              ]}
            />
            {settings.orientation !== 'auto' && <span className="small muted">{t('reader.orientationForced')}</span>}
          </div>
        </div>
      </Sheet>

      <Sheet open={panel === 'menu'} onClose={() => setPanel('none')}>
        <div className="stack">
          {page.hasPhoto && (
            <button className="btn block" onClick={() => setPanel('photo')}>
              <Icon name="image" /> {t('reader.showPhoto')}
            </button>
          )}
          <button
            className="btn block"
            onClick={() => {
              setDraft(page.text);
              setPanel('edit');
            }}
          >
            <Icon name="edit" /> {t('reader.editText')}
          </button>
          <button className="btn block danger" onClick={() => setPanel('delete')}>
            <Icon name="trash" /> {t('reader.deletePage')}
          </button>
        </div>
      </Sheet>

      <Sheet open={panel === 'photo'} onClose={() => setPanel('none')}>
        {photoUrl ? <img src={photoUrl} alt="" className="photo-full" /> : <Spinner />}
      </Sheet>

      <Sheet open={panel === 'edit'} onClose={() => setPanel('none')} title={t('reader.editText')}>
        <div className="stack">
          <textarea className="input jp" lang="ja" value={draft} onChange={(e) => setDraft(e.target.value)} style={{ minHeight: '45vh' }} />
          <button className="btn primary block" disabled={!draft.trim()} onClick={saveEdit}>
            {t('common.save')}
          </button>
        </div>
      </Sheet>

      <ConfirmSheet
        open={panel === 'delete'}
        title={t('reader.deleteTitle')}
        message={t('reader.deleteBody')}
        confirmLabel={t('reader.deletePage')}
        danger
        onClose={() => setPanel('none')}
        onConfirm={async () => {
          const materialId = page.materialId;
          await deletePage(page.id!);
          navigate(`/m/${materialId}`, { replace: true });
        }}
      />
    </>
  );
}
