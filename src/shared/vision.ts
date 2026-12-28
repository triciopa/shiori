/**
 * Compact form of a Cloud Vision DOCUMENT_TEXT_DETECTION result: one tuple per symbol,
 * grouped in Vision's paragraphs and in Vision's reading order. Used by the /api/ocr
 * function (to keep the response small) and by the client (to analyze it).
 */
export type CompactSymbol = [text: string, x0: number, y0: number, x1: number, y1: number, conf: number, brk: number];

export interface CompactPage {
  w: number;
  h: number;
  paragraphs: CompactSymbol[][];
}

/** detectedBreak codes kept in CompactSymbol[6]. */
export const BREAK = { NONE: 0, SPACE: 1, SURE_SPACE: 2, EOL_SURE_SPACE: 3, HYPHEN: 4, LINE_BREAK: 5 } as const;

const BREAK_CODES: Record<string, number> = {
  UNKNOWN: 0,
  SPACE: 1,
  SURE_SPACE: 2,
  EOL_SURE_SPACE: 3,
  HYPHEN: 4,
  LINE_BREAK: 5,
};

interface VVertex {
  x?: number;
  y?: number;
}
interface VSymbol {
  text?: string;
  confidence?: number;
  boundingBox?: { vertices?: VVertex[] };
  property?: { detectedBreak?: { type?: string } };
}
interface VWord {
  symbols?: VSymbol[];
}
interface VParagraph {
  words?: VWord[];
}
interface VBlock {
  paragraphs?: VParagraph[];
}
interface VPage {
  width?: number;
  height?: number;
  blocks?: VBlock[];
}

export function compactVision(response: unknown): CompactPage {
  const pages = (response as { fullTextAnnotation?: { pages?: VPage[] } } | null)?.fullTextAnnotation?.pages ?? [];
  const page = pages[0];
  if (!page) return { w: 0, h: 0, paragraphs: [] };
  const paragraphs: CompactSymbol[][] = [];
  for (const block of page.blocks ?? []) {
    for (const para of block.paragraphs ?? []) {
      const syms: CompactSymbol[] = [];
      for (const word of para.words ?? []) {
        for (const s of word.symbols ?? []) {
          const vs = s.boundingBox?.vertices ?? [];
          if (!s.text || vs.length === 0) continue;
          const xs = vs.map((v) => v.x ?? 0);
          const ys = vs.map((v) => v.y ?? 0);
          syms.push([
            s.text,
            Math.min(...xs),
            Math.min(...ys),
            Math.max(...xs),
            Math.max(...ys),
            Math.round((s.confidence ?? 1) * 100),
            BREAK_CODES[s.property?.detectedBreak?.type ?? ''] ?? 0,
          ]);
        }
      }
      if (syms.length) paragraphs.push(syms);
    }
  }
  return { w: page.width ?? 0, h: page.height ?? 0, paragraphs };
}
