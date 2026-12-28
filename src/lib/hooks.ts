import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { db } from '../db/db';
import { reviewQueue } from '../db/repo';
import { getSettings } from './settings';

/** Cards that can be reviewed right now (refreshes every minute and on changes). */
export function useDueCount(): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 60_000);
    return () => clearInterval(id);
  }, []);
  const count = useLiveQuery(async () => {
    await db.reviews.count(); // re-run after each review
    await db.cards.count();
    const s = getSettings();
    const q = await reviewQueue(new Date(), { newPerDay: s.newPerDay, maxReviews: s.maxReviews });
    return q.cards.length;
  }, [tick]);
  return count ?? 0;
}

/** Object URL for a page photo, revoked when the component unmounts. */
export function usePhotoUrl(pageId: number | undefined): string | undefined {
  const photo = useLiveQuery(() => (pageId ? db.photos.get(pageId) : undefined), [pageId]);
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!photo) {
      setUrl(undefined);
      return;
    }
    const u = URL.createObjectURL(photo.blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [photo]);
  return url;
}
