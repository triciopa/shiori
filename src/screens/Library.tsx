import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { Empty, Icon, Sheet, TopBar } from '../components/ui';
import { db } from '../db/db';
import { createMaterial, MATERIAL_COLORS } from '../db/repo';
import { useSettings } from '../lib/settings';
import { useDueCount } from '../lib/hooks';

export function MaterialForm({
  initialTitle = '',
  initialColor = MATERIAL_COLORS[0],
  submitLabel,
  onSubmit,
}: {
  initialTitle?: string;
  initialColor?: string;
  submitLabel: string;
  onSubmit: (title: string, color: string) => void;
}) {
  const { t } = useTranslation();
  const [title, setTitle] = useState(initialTitle);
  const [color, setColor] = useState(initialColor);
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (title.trim()) onSubmit(title.trim(), color);
      }}
    >
      <label className="field">
        <span>{t('library.materialTitle')}</span>
        <input className="input" value={title} autoFocus placeholder={t('library.materialPlaceholder')} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <div className="field">
        <span>{t('library.color')}</span>
        <div className="row wrap">
          {MATERIAL_COLORS.map((c) => (
            <button
              type="button"
              key={c}
              aria-label={c}
              className={`color-dot ${c === color ? 'on' : ''}`}
              style={{ background: c }}
              onClick={() => setColor(c)}
            />
          ))}
        </div>
      </div>
      <button className="btn primary block" disabled={!title.trim()}>
        {submitLabel}
      </button>
    </form>
  );
}

export default function Library() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const settings = useSettings();
  const [creating, setCreating] = useState(false);
  const materials = useLiveQuery(() => db.materials.orderBy('updatedAt').reverse().toArray(), []);
  const pageCounts = useLiveQuery(async () => {
    const pages = await db.pages.toArray();
    const counts = new Map<number, number>();
    pages.forEach((p) => counts.set(p.materialId, (counts.get(p.materialId) ?? 0) + 1));
    return counts;
  }, []);
  const lastRead = useLiveQuery(() => db.pages.orderBy('readAt').reverse().first(), []);
  const lastMaterial = useLiveQuery(() => (lastRead ? db.materials.get(lastRead.materialId) : undefined), [lastRead?.materialId]);
  const wordStats = useLiveQuery(async () => {
    const [learning, known] = await Promise.all([db.words.where('status').equals('learning').count(), db.words.where('status').equals('known').count()]);
    return { learning, known };
  }, []);
  const due = useDueCount();

  const fmtDate = (ms: number) => new Date(ms).toLocaleDateString(i18n.language, { day: 'numeric', month: 'short' });

  return (
    <>
      <TopBar brand right={<Link className="icon-btn" to="/settings" aria-label={t('nav.settings')}>設</Link>} />
      <main className="content">
        <div className="stats">
          <Link className="stat accent" to="/review">
            <b>{due}</b>
            <span>{t('library.dueToday')}</span>
          </Link>
          <Link className="stat" to="/vocab">
            <b>{wordStats?.learning ?? 0}</b>
            <span>{t('library.learning')}</span>
          </Link>
          <Link className="stat" to="/vocab">
            <b>{wordStats?.known ?? 0}</b>
            <span>{t('library.known')}</span>
          </Link>
        </div>

        {!settings.accessCode && (
          <div className="notice" style={{ marginTop: 14 }}>
            {t('library.setupNotice')} <Link to="/settings">{t('library.setupLink')}</Link>
          </div>
        )}

        {lastRead && lastMaterial && (
          <>
            <div className="section-title">{t('library.continue')}</div>
            <Link className="card" to={`/p/${lastRead.id}`}>
              <div className="row between">
                <div className="grow">
                  <div className="small muted ellipsis">
                    {lastMaterial.title} · {t('library.pageN', { n: lastRead.n })}
                  </div>
                  <div className="jp ellipsis" style={{ fontSize: 19, marginTop: 4 }}>
                    {lastRead.text.slice(0, 60)}
                  </div>
                </div>
                <Icon name="chevron" />
              </div>
            </Link>
          </>
        )}

        <div className="section-title row between">
          <span>{t('library.materials')}</span>
          <button className="btn small" onClick={() => setCreating(true)}>
            <Icon name="plus" size={18} /> {t('library.newMaterial')}
          </button>
        </div>

        {materials && materials.length === 0 && (
          <div className="card">
            <Empty glyph="栞" title={t('library.emptyTitle')}>
              <p className="small">{t('library.emptyBody')}</p>
              <button className="btn primary" onClick={() => navigate('/capture')}>
                <Icon name="camera" /> {t('library.firstPhoto')}
              </button>
            </Empty>
          </div>
        )}

        {materials && materials.length > 0 && (
          <div className="list">
            {materials.map((m) => (
              <Link key={m.id} to={`/m/${m.id}`}>
                <span className="swatch" style={{ background: m.color }} />
                <div className="grow">
                  <div className="ellipsis" style={{ fontWeight: 700 }}>
                    {m.title}
                  </div>
                  <div className="small muted">
                    {t('library.pages', { count: pageCounts?.get(m.id!) ?? 0 })} · {fmtDate(m.updatedAt)}
                  </div>
                </div>
                <Icon name="chevron" />
              </Link>
            ))}
          </div>
        )}
      </main>

      <Sheet open={creating} onClose={() => setCreating(false)} title={t('library.newMaterial')}>
        <MaterialForm
          submitLabel={t('common.create')}
          onSubmit={async (title, color) => {
            const id = await createMaterial(title, color);
            setCreating(false);
            navigate(`/m/${id}`);
          }}
        />
      </Sheet>
    </>
  );
}
