import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Icon, Segmented, Spinner, TopBar } from '../components/ui';
import { db } from '../db/db';
import { addPage, createMaterial } from '../db/repo';
import { ApiError } from '../lib/api';
import { useSettings } from '../lib/settings';
import { normalizeText, remapRanges } from '../lib/text';
import { countPhoto, photosLeftToday } from '../lib/usage';
import { onTokenizerProgress, tokenize, warmupTokenizer } from '../nlp/client';
import { analyzeVision, type OcrAnalysis } from '../ocr/analyze';
import { recognize } from '../ocr/client';
import { prepareImage, type PreparedImage } from '../ocr/image';

type Mode = 'pick' | 'working' | 'review' | 'paste' | 'saving';

export function errorMessageKey(e: unknown): string {
  if (e instanceof ApiError) return `errors.${e.code}`;
  return 'errors.generic';
}

export default function Capture() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const settings = useSettings();
  const [params] = useSearchParams();
  const preset = Number(params.get('m')) || undefined;
  const materials = useLiveQuery(() => db.materials.orderBy('updatedAt').reverse().toArray(), []);
  const [materialId, setMaterialId] = useState<number | 'new' | undefined>(preset);
  const [newTitle, setNewTitle] = useState('');
  const [mode, setMode] = useState<Mode>(params.get('paste') ? 'paste' : 'pick');
  const [step, setStep] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [photo, setPhoto] = useState<PreparedImage | null>(null);
  const [analysis, setAnalysis] = useState<OcrAnalysis | null>(null);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(false);
  const [orientation, setOrientation] = useState<'h' | 'v'>('h');
  const [tokProgress, setTokProgress] = useState(0);
  const cameraInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);
  const photoUrl = useMemo(() => (photo ? URL.createObjectURL(photo.blob) : undefined), [photo]);
  useEffect(() => () => (photoUrl ? URL.revokeObjectURL(photoUrl) : undefined), [photoUrl]);
  useEffect(() => onTokenizerProgress(setTokProgress), []);
  // The tokenizer's dictionary (about 18 MB, downloaded once) loads while the user takes the photo.
  useEffect(() => {
    warmupTokenizer().catch(() => {});
  }, []);

  useEffect(() => {
    if (materialId !== undefined || materials === undefined) return;
    setMaterialId(materials[0]?.id ?? 'new');
  }, [materials, materialId]);

  const left = photosLeftToday();

  async function ensureMaterial(): Promise<number> {
    if (typeof materialId === 'number') return materialId;
    const id = await createMaterial(newTitle.trim() || t('capture.untitled'));
    setMaterialId(id);
    return id;
  }

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (photosLeftToday() <= 0) {
      setError('errors.dailyLimit');
      return;
    }
    try {
      setMode('working');
      setStep(t('capture.preparing'));
      const img = await prepareImage(file);
      setPhoto(img);
      setStep(t('capture.reading'));
      const page = await recognize(img.blob);
      countPhoto();
      const a = analyzeVision(page);
      setAnalysis(a);
      setText(a.text);
      setOrientation(settings.orientation === 'auto' ? a.orientation : settings.orientation);
      setEditing(false);
      setMode('review');
    } catch (e) {
      if (!(e instanceof ApiError)) console.error(e);
      setError(errorMessageKey(e));
      setMode('pick');
    }
  }

  async function save(source: 'photo' | 'text') {
    const finalText = normalizeText(text);
    if (!finalText) return;
    setError(null);
    setMode('saving');
    setStep(t('capture.tokenizing'));
    try {
      const id = await ensureMaterial();
      const words = await tokenize(finalText);
      const lowConf = analysis
        ? remapRanges(
            analysis.text,
            finalText,
            analysis.lowConf.map((i) => ({ start: i, end: i + 1 })),
          ).map((r) => r.start)
        : [];
      const pageId = await addPage({
        materialId: id,
        text: finalText,
        orientation,
        rubies: analysis ? remapRanges(analysis.text, finalText, analysis.rubies) : [],
        lowConf,
        words,
        source,
        photo: source === 'photo' && photo ? photo : undefined,
      });
      navigate(`/p/${pageId}`, { replace: true });
    } catch (e) {
      if (!(e instanceof ApiError)) console.error(e);
      setError(errorMessageKey(e));
      setMode(source === 'photo' ? 'review' : 'paste');
    }
  }

  const materialPicker = (
    <div className="stack">
      <label className="field">
        <span>{t('capture.material')}</span>
        <select
          className="input"
          value={materialId === undefined ? '' : String(materialId)}
          onChange={(e) => setMaterialId(e.target.value === 'new' ? 'new' : Number(e.target.value))}
        >
          {materials?.map((m) => (
            <option key={m.id} value={m.id}>
              {m.title}
            </option>
          ))}
          <option value="new">{t('capture.newMaterial')}</option>
        </select>
      </label>
      {materialId === 'new' && (
        <input className="input" placeholder={t('library.materialPlaceholder')} value={newTitle} onChange={(e) => setNewTitle(e.target.value)} />
      )}
    </div>
  );

  const lowSet = new Set(analysis ? remapRanges(analysis.text, text, analysis.lowConf.map((i) => ({ start: i, end: i + 1 }))).map((r) => r.start) : []);
  // Characters with their UTF-16 offset, so marks line up with lowConf offsets.
  const chars: { ch: string; at: number }[] = [];
  for (let at = 0; at < text.length; ) {
    const ch = String.fromCodePoint(text.codePointAt(at)!);
    chars.push({ ch, at });
    at += ch.length;
  }

  return (
    <>
      <TopBar back={preset ? `/m/${preset}` : '/'} title={t('capture.title')} />
      <main className="content stack">
        {error && (
          <div className="notice error" role="alert">
            {t(error)}{' '}
            {(error === 'errors.auth' || error === 'errors.config') && <Link to="/settings">{t('capture.openSettings')}</Link>}
          </div>
        )}

        {mode === 'pick' && (
          <>
            {materialPicker}
            <button className="btn primary block big" onClick={() => cameraInput.current?.click()} disabled={left <= 0}>
              <Icon name="camera" /> {t('capture.takePhoto')}
            </button>
            <button className="btn block" onClick={() => galleryInput.current?.click()} disabled={left <= 0}>
              <Icon name="image" /> {t('capture.fromGallery')}
            </button>
            <button className="btn block ghost" onClick={() => setMode('paste')}>
              <Icon name="text" /> {t('capture.pasteText')}
            </button>
            <p className="small muted center">{t('capture.left', { count: left })}</p>
            <div className="card small muted">
              <b>{t('capture.tipsTitle')}</b>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                <li>{t('capture.tip1')}</li>
                <li>{t('capture.tip2')}</li>
                <li>{t('capture.tip3')}</li>
              </ul>
            </div>
            <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={(e) => handleFile(e.target.files?.[0])} />
            <input ref={galleryInput} type="file" accept="image/*" hidden onChange={(e) => handleFile(e.target.files?.[0])} />
          </>
        )}

        {(mode === 'working' || mode === 'saving') && (
          <div className="card stack center" style={{ alignItems: 'center', padding: 28 }}>
            <Spinner />
            <div>{step}</div>
            {mode === 'saving' && tokProgress > 0 && tokProgress < 1 && (
              <div style={{ width: '100%' }}>
                <div className="small muted">{t('capture.dictDownload')}</div>
                <div className="progress">
                  <div style={{ width: `${Math.round(tokProgress * 100)}%` }} />
                </div>
              </div>
            )}
            {photoUrl && mode === 'working' && <img src={photoUrl} alt="" className="photo-full" style={{ maxHeight: '40vh', objectFit: 'contain' }} />}
          </div>
        )}

        {mode === 'review' && analysis && (
          <>
            {photoUrl && (
              <details className="card tight">
                <summary className="small muted">{t('capture.showPhoto')}</summary>
                <img src={photoUrl} alt="" className="photo-full" style={{ marginTop: 8 }} />
              </details>
            )}
            <div className="chips">
              <span className="badge">{analysis.orientation === 'v' ? t('capture.detectedVertical') : t('capture.detectedHorizontal')}</span>
              {analysis.stats.ruby > 0 && <span className="badge">{t('capture.rubyRemoved', { count: analysis.stats.ruby })}</span>}
              {lowSet.size > 0 && <span className="badge warn">{t('capture.lowConf', { count: lowSet.size })}</span>}
            </div>
            {!text.trim() && <div className="notice">{t('capture.noText')}</div>}
            <div className="card">
              <div className="row between" style={{ marginBottom: 8 }}>
                <b>{t('capture.reviewTitle')}</b>
                <button className="btn small" onClick={() => setEditing((v) => !v)}>
                  <Icon name="edit" size={18} /> {editing ? t('capture.preview') : t('capture.edit')}
                </button>
              </div>
              {editing ? (
                <textarea className="input jp" value={text} onChange={(e) => setText(e.target.value)} lang="ja" />
              ) : (
                <div className="preview-text" lang="ja">
                  {chars.map(({ ch, at }) => (lowSet.has(at) ? <mark key={at}>{ch}</mark> : ch))}
                </div>
              )}
              {lowSet.size > 0 && !editing && <p className="small muted">{t('capture.lowConfHint')}</p>}
            </div>
            <div className="field">
              <span>{t('capture.orientation')}</span>
              <Segmented
                value={orientation}
                onChange={setOrientation}
                options={[
                  { value: 'h', label: t('reader.horizontal') },
                  { value: 'v', label: t('reader.vertical') },
                ]}
              />
            </div>
            {materialPicker}
            <button className="btn primary block big" disabled={!text.trim()} onClick={() => save('photo')}>
              <Icon name="check" /> {t('capture.saveAndRead')}
            </button>
            <button
              className="btn block ghost"
              onClick={() => {
                setPhoto(null);
                setAnalysis(null);
                setText('');
                setMode('pick');
              }}
            >
              {t('capture.discard')}
            </button>
          </>
        )}

        {mode === 'paste' && (
          <>
            {materialPicker}
            <label className="field">
              <span>{t('capture.pasteLabel')}</span>
              <textarea className="input jp" lang="ja" value={text} placeholder="今日はいい天気ですね。" onChange={(e) => setText(e.target.value)} />
            </label>
            <div className="field">
              <span>{t('capture.orientation')}</span>
              <Segmented
                value={orientation}
                onChange={setOrientation}
                options={[
                  { value: 'h', label: t('reader.horizontal') },
                  { value: 'v', label: t('reader.vertical') },
                ]}
              />
            </div>
            <button className="btn primary block big" disabled={!text.trim()} onClick={() => save('text')}>
              <Icon name="check" /> {t('capture.saveAndRead')}
            </button>
            <button className="btn block ghost" onClick={() => setMode('pick')}>
              {t('common.cancel')}
            </button>
          </>
        )}
      </main>
    </>
  );
}
