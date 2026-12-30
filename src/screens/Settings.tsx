import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ConfirmSheet, Icon, Segmented, Switch, TopBar, useToast } from '../components/ui';
import { exportBackup, importBackup } from '../db/backup';
import { apiHealth, ApiError, type Health } from '../lib/api';
import { updateSettings, useSettings, type FuriganaMode, type UiLang } from '../lib/settings';
import { DAILY_PHOTO_LIMIT, photosUsedToday } from '../lib/usage';

function formatBytes(n: number, lang: string): string {
  const mb = n / 1e6;
  return new Intl.NumberFormat(lang, { maximumFractionDigits: mb < 10 ? 1 : 0 }).format(mb) + ' MB';
}

export default function Settings() {
  const { t, i18n } = useTranslation();
  const s = useSettings();
  const toast = useToast();
  const [code, setCode] = useState(s.accessCode);
  const [health, setHealth] = useState<Health | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [storage, setStorage] = useState<{ usage: number; quota: number; persisted: boolean } | null>(null);
  const [importText, setImportText] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    (async () => {
      try {
        const est = await navigator.storage?.estimate?.();
        const persisted = (await navigator.storage?.persisted?.()) ?? false;
        if (est) setStorage({ usage: est.usage ?? 0, quota: est.quota ?? 0, persisted });
      } catch {
        /* not supported */
      }
    })();
  }, []);

  async function check() {
    setChecking(true);
    setHealth(null);
    setHealthError(null);
    try {
      setHealth(await apiHealth());
    } catch (e) {
      setHealthError(e instanceof ApiError ? t(`errors.${e.code}`) : t('errors.generic'));
    } finally {
      setChecking(false);
    }
  }

  async function saveCode() {
    updateSettings({ accessCode: code.trim() });
    await check();
  }

  async function doExport(photos: boolean) {
    const blob = await exportBackup(photos);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `shiori-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  return (
    <>
      <TopBar title={t('settings.title')} />
      <main className="content">
        <div className="section-title">{t('settings.language')}</div>
        <div className="card stack">
          <Segmented<UiLang>
            value={s.uiLang}
            onChange={(v) => updateSettings({ uiLang: v })}
            options={[
              { value: 'es', label: 'Español' },
              { value: 'en', label: 'English' },
              { value: 'pt', label: 'Português' },
            ]}
          />
          <div className="toggle-row">
            <div>
              <div>{t('settings.translateMeanings')}</div>
              <div className="small muted">{t('settings.translateMeaningsHint')}</div>
            </div>
            <Switch checked={s.translateMeanings} onChange={(v) => updateSettings({ translateMeanings: v })} label={t('settings.translateMeanings')} />
          </div>
        </div>

        <div className="section-title">{t('settings.reading')}</div>
        <div className="card stack">
          <div className="field">
            <span>{t('settings.furigana')}</span>
            <Segmented<FuriganaMode>
              value={s.furigana}
              onChange={(v) => updateSettings({ furigana: v })}
              options={[
                { value: 'all', label: t('settings.furiganaAll') },
                { value: 'new', label: t('settings.furiganaNew') },
                { value: 'none', label: t('settings.furiganaNone') },
              ]}
            />
          </div>
          <div className="field">
            <span>{t('settings.orientation')}</span>
            <Segmented
              value={s.orientation}
              onChange={(v) => updateSettings({ orientation: v })}
              options={[
                { value: 'auto', label: t('settings.orientationAuto') },
                { value: 'h', label: t('reader.horizontal') },
                { value: 'v', label: t('reader.vertical') },
              ]}
            />
          </div>
          <label className="field">
            <span>
              {t('settings.textSize')} · {Math.round(s.fontScale * 100)}%
            </span>
            <input type="range" min={0.8} max={1.6} step={0.1} value={s.fontScale} onChange={(e) => updateSettings({ fontScale: Number(e.target.value) })} />
          </label>
        </div>

        <div className="section-title">{t('settings.review')}</div>
        <div className="card stack">
          <label className="field">
            <span>
              {t('settings.retention')} · {Math.round(s.retention * 100)}%
            </span>
            <input type="range" min={0.8} max={0.97} step={0.01} value={s.retention} onChange={(e) => updateSettings({ retention: Number(e.target.value) })} />
            <span className="small muted">{t('settings.retentionHint')}</span>
          </label>
          <div className="row">
            <label className="field grow">
              <span>{t('settings.newPerDay')}</span>
              <input
                className="input"
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                value={s.newPerDay}
                onChange={(e) => updateSettings({ newPerDay: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })}
              />
            </label>
            <label className="field grow">
              <span>{t('settings.maxReviews')}</span>
              <input
                className="input"
                type="number"
                inputMode="numeric"
                min={10}
                max={999}
                value={s.maxReviews}
                onChange={(e) => updateSettings({ maxReviews: Math.max(10, Math.min(999, Number(e.target.value) || 10)) })}
              />
            </label>
          </div>
          <div className="toggle-row">
            <div className="grow">
              <div>{t('settings.kanjiWriting')}</div>
              <div className="small muted">{t('settings.kanjiWritingHint')}</div>
            </div>
            <Switch checked={s.kanjiWriting} onChange={(v) => updateSettings({ kanjiWriting: v })} label={t('settings.kanjiWriting')} />
          </div>
          <div className="toggle-row">
            <div className="grow">
              <div>{t('settings.composeCards')}</div>
              <div className="small muted">{t('settings.composeCardsHint')}</div>
            </div>
            <Switch checked={s.composeCards} onChange={(v) => updateSettings({ composeCards: v })} label={t('settings.composeCards')} />
          </div>
        </div>

        <div className="section-title">{t('settings.connection')}</div>
        <div className="card stack">
          <p className="small muted" style={{ margin: 0 }}>
            {t('settings.codeHint')}
          </p>
          <label className="field">
            <span>{t('settings.accessCode')}</span>
            <input className="input" type="password" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} />
          </label>
          <div className="row">
            <button className="btn primary" onClick={saveCode}>
              {t('settings.saveAndCheck')}
            </button>
            <button className="btn" onClick={check} disabled={checking}>
              {checking ? t('settings.checking') : t('settings.check')}
            </button>
          </div>
          {health && (
            <div className={`notice ${health.google && health.codeOk ? 'ok' : 'error'}`}>
              {!health.google
                ? t('settings.healthNoKey')
                : !health.codeRequired
                  ? t('settings.healthNoCode')
                  : health.codeOk
                    ? t('settings.healthOk')
                    : t('settings.healthBadCode')}
            </div>
          )}
          {healthError && <div className="notice error">{healthError}</div>}
          <div className="small muted">{t('settings.photosToday', { used: photosUsedToday(), limit: DAILY_PHOTO_LIMIT })}</div>
        </div>

        <div className="section-title">{t('settings.data')}</div>
        <div className="card stack">
          <p className="small muted" style={{ margin: 0 }}>
            {t('settings.dataHint')}
          </p>
          {storage && (
            <div className="small">
              {t('settings.storageUsed', { used: formatBytes(storage.usage, i18n.language), quota: formatBytes(storage.quota, i18n.language) })}
              {storage.persisted ? ` · ${t('settings.persisted')}` : ''}
            </div>
          )}
          {storage && !storage.persisted && (
            <button
              className="btn"
              onClick={async () => {
                const ok = await navigator.storage?.persist?.();
                setStorage((st) => (st ? { ...st, persisted: !!ok } : st));
                toast(ok ? t('settings.persistOk') : t('settings.persistNo'));
              }}
            >
              {t('settings.persist')}
            </button>
          )}
          <div className="row wrap">
            <button className="btn" onClick={() => doExport(false)}>
              {t('settings.export')}
            </button>
            <button className="btn" onClick={() => doExport(true)}>
              {t('settings.exportPhotos')}
            </button>
            <button className="btn" onClick={() => fileInput.current?.click()}>
              {t('settings.import')}
            </button>
          </div>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) setImportText(await f.text());
              e.target.value = '';
            }}
          />
        </div>

        <div className="section-title">{t('settings.install')}</div>
        <div className="card small">
          <p style={{ marginTop: 0 }}>{t('settings.installIos')}</p>
          <p style={{ marginBottom: 0 }} className="muted">
            {t('settings.installOther')}
          </p>
        </div>

        <div className="section-title">{t('settings.about')}</div>
        <Link className="card row between" to="/about">
          <span>{t('settings.credits')}</span>
          <Icon name="chevron" />
        </Link>
      </main>

      <ConfirmSheet
        open={importText !== null}
        title={t('settings.importTitle')}
        message={t('settings.importBody')}
        confirmLabel={t('settings.import')}
        danger
        onClose={() => setImportText(null)}
        onConfirm={async () => {
          try {
            const sum = await importBackup(importText ?? '');
            toast(t('settings.imported', { pages: sum.pages, words: sum.words }));
          } catch {
            toast(t('settings.importError'));
          }
        }}
      />
    </>
  );
}
