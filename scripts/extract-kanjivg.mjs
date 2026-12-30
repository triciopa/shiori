// Extracts stroke paths, stroke-number positions and component trees from a KanjiVG
// checkout into data/kanjivg.json.gz (committed, read by build-dict.mjs).
//
//   git clone --depth 1 https://github.com/KanjiVG/kanjivg.git /tmp/kanjivg
//   node scripts/extract-kanjivg.mjs /tmp/kanjivg
//
// KanjiVG © Ulrich Apel, CC BY-SA 3.0 (https://kanjivg.tagaini.net). See ATTRIBUTION.md.
//
// Output, one entry per character:
//   { s: ["M26,15.25c…", …],        stroke paths in writing order (109×109 grid)
//     n: [[20,14], …],              where KanjiVG puts each stroke number
//     t: [node, …] }                components, nested
//   node = { e: "言", s: [0,1,…],   element and the strokes it covers
//            o?: "水",              original form (氵 → 水)
//            p?: "left",            position
//            r?: 1, ph?: 1,         radical / phonetic component
//            c?: [node, …] }

import { execSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const src = process.argv[2];
if (!src) {
  console.error('usage: node scripts/extract-kanjivg.mjs <kanjivg checkout>');
  process.exit(1);
}
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(src, 'kanji');
let commit = 'unknown';
try {
  commit = execSync('git rev-parse HEAD', { cwd: src }).toString().trim();
} catch {
  /* not a git checkout */
}

const attr = (tag, name) => {
  const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
  return m ? m[1] : undefined;
};

function parse(svg) {
  const strokes = [];
  const numbers = [];
  const root = { c: [] };
  const stack = [root];
  let numbersDepth = 0; // stack depth inside the StrokeNumbers group, 0 outside
  const re = /<g\b[^>]*>|<\/g>|<path\b[^>]*\/>|<text\b[^>]*>([^<]*)<\/text>/g;
  for (let m; (m = re.exec(svg)); ) {
    const tag = m[0];
    if (tag.startsWith('<g')) {
      const id = attr(tag, 'id') ?? '';
      if (id.startsWith('kvg:StrokeNumbers')) {
        stack.push({ c: [] }); // not attached to the tree
        numbersDepth = stack.length;
        continue;
      }
      if (id.startsWith('kvg:StrokePaths')) {
        stack.push(root); // its groups hang from the root
        continue;
      }
      const node = { e: attr(tag, 'kvg:element'), s: [], c: [] };
      const o = attr(tag, 'kvg:original');
      const p = attr(tag, 'kvg:position');
      const r = attr(tag, 'kvg:radical');
      const ph = attr(tag, 'kvg:phon');
      const part = attr(tag, 'kvg:part');
      if (o) node.o = o;
      if (p) node.p = p;
      if (r) node.r = 1;
      if (ph) node.ph = 1;
      if (part) node.part = part;
      stack[stack.length - 1].c.push(node);
      stack.push(node);
    } else if (tag === '</g>') {
      stack.pop();
      if (stack.length < numbersDepth) numbersDepth = 0;
    } else if (tag.startsWith('<path')) {
      const d = attr(tag, 'd');
      const id = attr(tag, 'id') ?? '';
      const num = Number(/-s(\d+)/.exec(id)?.[1] ?? strokes.length + 1);
      strokes.push({ num, d });
      // every enclosing named group covers this stroke
      for (const g of stack) if (g.s) g.s.push(num);
    } else if (numbersDepth) {
      const t = /matrix\(1 0 0 1 ([\d.-]+) ([\d.-]+)\)/.exec(tag);
      if (t) numbers.push([Math.round(Number(t[1])), Math.round(Number(t[2]))]);
    }
  }
  strokes.sort((a, b) => a.num - b.num);
  const order = new Map(strokes.map((s, i) => [s.num, i]));
  return { strokes: strokes.map((s) => s.d), numbers, root, order };
}

/** Drops unnamed groups (lifting their children), merges split parts, maps stroke numbers to indices. */
function clean(nodes, order) {
  const out = [];
  for (const n of nodes) {
    const children = clean(n.c ?? [], order);
    if (!n.e) {
      out.push(...children);
      continue;
    }
    const node = { e: n.e, s: [...new Set(n.s.map((x) => order.get(x)))].sort((a, b) => a - b) };
    for (const k of ['o', 'p', 'r', 'ph']) if (n[k] !== undefined) node[k] = n[k];
    if (children.length) node.c = children;
    const twin = n.part ? out.find((x) => x.e === n.e && x._part) : undefined;
    if (twin) {
      twin.s = [...new Set([...twin.s, ...node.s])].sort((a, b) => a - b);
      if (node.c) twin.c = [...(twin.c ?? []), ...node.c];
      continue;
    }
    if (n.part) node._part = true;
    out.push(node);
  }
  return out;
}

const strip = (nodes) =>
  nodes.map((n) => {
    const { _part, c, ...rest } = n;
    return c ? { ...rest, c: strip(c) } : rest;
  });

const data = {};
let count = 0;
for (const file of readdirSync(dir).sort()) {
  if (!/^[0-9a-f]{5}\.svg$/.test(file)) continue; // main set only, no variant files
  const ch = String.fromCodePoint(parseInt(file.slice(0, 5), 16));
  const { strokes, numbers, root, order } = parse(readFileSync(path.join(dir, file), 'utf8'));
  if (!strokes.length) continue;
  // root.c[0] is the character's own group; its children are the components
  const self = root.c[0];
  const tree = strip(clean(self?.c ?? [], order));
  const entry = { s: strokes, n: numbers.length === strokes.length ? numbers : [] };
  if (tree.length) entry.t = tree;
  data[ch] = entry;
  count++;
}

const json = JSON.stringify({ source: 'KanjiVG', license: 'CC BY-SA 3.0', commit, data });
writeFileSync(path.join(ROOT, 'data', 'kanjivg.json.gz'), gzipSync(json, { level: 9 }));
console.log(`kanjivg ${commit.slice(0, 7)}: ${count} characters, ${(json.length / 1e6).toFixed(1)} MB → data/kanjivg.json.gz`);
