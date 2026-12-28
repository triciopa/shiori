import { browserLoader } from './loader';
import { buildTokenizer, tokenizeToWords, type Tokenizer } from './tokenize';

interface Req {
  id: number;
  text?: string;
  warmup?: boolean;
}

const ctx = self as unknown as {
  onmessage: ((ev: MessageEvent<Req>) => void) | null;
  postMessage: (msg: unknown) => void;
};

let ready: Promise<Tokenizer> | null = null;
let loadedBytes = 0;

ctx.onmessage = async (ev) => {
  const { id, text, warmup } = ev.data;
  try {
    ready ??= buildTokenizer(
      browserLoader((_name, bytes) => {
        loadedBytes += bytes;
        ctx.postMessage({ progress: loadedBytes });
      }),
    );
    const tokenizer = await ready;
    if (warmup) ctx.postMessage({ id, ok: true });
    else ctx.postMessage({ id, words: tokenizeToWords(tokenizer, text ?? '') });
  } catch (e) {
    ready = null;
    ctx.postMessage({ id, error: e instanceof Error ? e.message : String(e) });
  }
};
