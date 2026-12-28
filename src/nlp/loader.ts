import type { LoaderConfig } from '@patdx/kuromoji';
import kuromojiMeta from '../generated/kuromojiMeta.json';

/** Loads kuromoji's dictionary files from /kuromoji/<version>/ and un-gzips them in the browser. */
export function browserLoader(onFile?: (name: string, bytes: number) => void): LoaderConfig {
  return {
    async loadArrayBuffer(url: string) {
      const name = url.split('/').pop() ?? url;
      const res = await fetch(`/kuromoji/${kuromojiMeta.version}/${name}`);
      if (!res.ok) throw new Error(`kuromoji ${name}: HTTP ${res.status}`);
      const buf = await res.arrayBuffer();
      onFile?.(name, buf.byteLength);
      const head = new Uint8Array(buf, 0, 2);
      if (head[0] === 0x1f && head[1] === 0x8b) {
        const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
        return new Response(stream).arrayBuffer();
      }
      return buf;
    },
  };
}
