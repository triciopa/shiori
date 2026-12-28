export interface Range {
  start: number;
  end: number;
}

const END = new Set(['。', '！', '？', '!', '?', '．', '…']);
const CLOSE = new Set(['」', '』', '）', ')', '】', '〉', '》', '"', '”', '’', '〕']);

/** Splits text into sentence ranges (UTF-16 offsets). Newlines always end a sentence. */
export function splitSentences(text: string): Range[] {
  const out: Range[] = [];
  let start = 0;
  const n = text.length;
  for (let i = 0; i < n; i++) {
    const c = text[i];
    if (c === '\n') {
      if (i > start) out.push({ start, end: i });
      start = i + 1;
      continue;
    }
    if (END.has(c)) {
      let j = i + 1;
      while (j < n && (END.has(text[j]) || CLOSE.has(text[j]))) j++;
      out.push({ start, end: j });
      start = j;
      i = j - 1;
    }
  }
  if (start < n) out.push({ start, end: n });
  return out.filter((r) => text.slice(r.start, r.end).trim().length > 0);
}

/** Splits text into paragraphs, keeping their offsets. */
export function splitParagraphs(text: string): Range[] {
  const out: Range[] = [];
  let start = 0;
  for (let i = 0; i <= text.length; i++) {
    if (i === text.length || text[i] === '\n') {
      if (text.slice(start, i).trim()) out.push({ start, end: i });
      start = i + 1;
    }
  }
  return out;
}

/** Normalizes text pasted or typed by the user: unifies line endings and trims spaces at line ends. */
export function normalizeText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/[ \t\u3000]+$/u, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Keeps annotations (ruby, highlights) valid after the text was edited: ranges before the
 * edit stay, ranges after it shift, ranges that overlap the edited part are dropped.
 */
export function remapRanges<T extends Range>(oldText: string, newText: string, ranges: T[]): T[] {
  if (oldText === newText) return ranges;
  let pre = 0;
  const max = Math.min(oldText.length, newText.length);
  while (pre < max && oldText[pre] === newText[pre]) pre++;
  let suf = 0;
  while (suf < max - pre && oldText[oldText.length - 1 - suf] === newText[newText.length - 1 - suf]) suf++;
  const oldEditEnd = oldText.length - suf;
  const delta = newText.length - oldText.length;
  const out: T[] = [];
  for (const r of ranges) {
    if (r.end <= pre) out.push(r);
    else if (r.start >= oldEditEnd) out.push({ ...r, start: r.start + delta, end: r.end + delta });
  }
  return out;
}
