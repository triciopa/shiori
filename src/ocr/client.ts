import { apiPost } from '../lib/api';
import type { CompactPage } from '../shared/vision';

export async function blobToBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Sends the photo to /api/ocr (Cloud Vision behind the server) and returns its symbols. */
export async function recognize(jpeg: Blob): Promise<CompactPage> {
  const image = await blobToBase64(jpeg);
  const { page } = await apiPost<{ page: CompactPage }>('/api/ocr', { image });
  return page;
}
