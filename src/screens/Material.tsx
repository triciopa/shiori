import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ConfirmSheet, Empty, Icon, Sheet, TopBar, useToast } from '../components/ui';
import { db } from '../db/db';
import { deleteMaterial, pagesOf, updateMaterial } from '../db/repo';
import { MaterialForm } from './Library';

export default function MaterialScreen() {
  const { id } = useParams();
  const materialId = Number(id);
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const toast = useToast();
  // undefined while loading, null when the material does not exist.
  const material = useLiveQuery(
    async () => (Number.isFinite(materialId) ? ((await db.materials.get(materialId)) ?? null) : null),
    [materialId],
  );
  const pages = useLiveQuery(() => (Number.isFinite(materialId) ? pagesOf(materialId) : []), [materialId]);
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (material === null) {
    return (
      <>
        <TopBar back="/" title="" />
        <main className="content">
          <Empty glyph="無" title={t('material.notFound')} />
        </main>
      </>
    );
  }

  return (
    <>
      <TopBar
        back="/"
        title={material?.title ?? ''}
        right={
          <button className="icon-btn" aria-label={t('common.more')} onClick={() => setMenu(true)}>
            <Icon name="more" />
          </button>
        }
      />
      <main className="content">
        <Link className="btn primary block big" to={`/capture?m=${materialId}`}>
          <Icon name="camera" /> {t('material.addPage')}
        </Link>

        <div className="section-title">{t('material.pages', { count: pages?.length ?? 0 })}</div>
        {pages && pages.length === 0 && (
          <div className="card">
            <Empty glyph="頁" title={t('material.noPages')} />
          </div>
        )}
        {pages && pages.length > 0 && (
          <div className="list">
            {pages.map((p) => (
              <Link key={p.id} to={`/p/${p.id}`}>
                <div className="thumb jp" style={{ display: 'grid', placeItems: 'center', fontSize: 18 }}>
                  {p.n}
                </div>
                <div className="grow">
                  <div className="jp ellipsis" style={{ fontSize: 17 }}>
                    {p.text.replace(/\n/g, ' ').slice(0, 60) || '—'}
                  </div>
                  <div className="small muted">
                    {new Date(p.createdAt).toLocaleDateString(i18n.language, { day: 'numeric', month: 'short' })}
                    {p.readAt ? ` · ${t('material.read')}` : ''}
                    {p.orientation === 'v' ? ` · ${t('reader.vertical')}` : ''}
                  </div>
                </div>
                <Icon name="chevron" />
              </Link>
            ))}
          </div>
        )}
      </main>

      <Sheet open={menu} onClose={() => setMenu(false)} title={material?.title}>
        <div className="stack">
          <button
            className="btn block"
            onClick={() => {
              setMenu(false);
              setEditing(true);
            }}
          >
            <Icon name="edit" /> {t('material.edit')}
          </button>
          <button
            className="btn block danger"
            onClick={() => {
              setMenu(false);
              setConfirmDelete(true);
            }}
          >
            <Icon name="trash" /> {t('material.delete')}
          </button>
        </div>
      </Sheet>

      <Sheet open={editing} onClose={() => setEditing(false)} title={t('material.edit')}>
        {material && (
          <MaterialForm
            initialTitle={material.title}
            initialColor={material.color}
            submitLabel={t('common.save')}
            onSubmit={async (title, color) => {
              await updateMaterial(materialId, { title, color });
              setEditing(false);
            }}
          />
        )}
      </Sheet>

      <ConfirmSheet
        open={confirmDelete}
        title={t('material.deleteTitle')}
        message={t('material.deleteBody', { count: pages?.length ?? 0 })}
        confirmLabel={t('material.delete')}
        danger
        onClose={() => setConfirmDelete(false)}
        onConfirm={async () => {
          await deleteMaterial(materialId);
          toast(t('material.deleted'));
          navigate('/');
        }}
      />
    </>
  );
}
