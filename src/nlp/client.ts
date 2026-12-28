import type { DisplayWord } from './tokenize';
import kuromojiMeta from '../generated/kuromojiMeta.json';

type Pending = { resolve: (v: DisplayWord[] | true) => void; reject: (e: Error) => void };

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, Pending>();
const progressListeners = new Set<(fraction: number) => void>();

export const TOKENIZER_BYTES: number = kuromojiMeta.bytes;

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./tokenizer.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (ev: MessageEvent) => {
    const msg = ev.data as { id?: number; words?: DisplayWord[]; ok?: boolean; error?: string; progress?: number };
    if (msg.progress !== undefined) {
      const f = Math.min(1, msg.progress / TOKENIZER_BYTES);
      progressListeners.forEach((l) => l(f));
      return;
    }
    if (msg.id === undefined) return;
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.error) p.reject(new Error(msg.error));
    else p.resolve(msg.words ?? true);
  };
  worker.onerror = (ev) => {
    const err = new Error(ev.message || 'tokenizer worker failed');
    pending.forEach((p) => p.reject(err));
    pending.clear();
    worker?.terminate();
    worker = null;
  };
  return worker;
}

function send(msg: { text?: string; warmup?: boolean }): Promise<DisplayWord[] | true> {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ id, ...msg });
  });
}

export function onTokenizerProgress(listener: (fraction: number) => void): () => void {
  progressListeners.add(listener);
  return () => progressListeners.delete(listener);
}

/** Loads the tokenizer's dictionary (about 18 MB the first time, then cached). */
export async function warmupTokenizer(): Promise<void> {
  await send({ warmup: true });
}

export async function tokenize(text: string): Promise<DisplayWord[]> {
  return (await send({ text })) as DisplayWord[];
}
