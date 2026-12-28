import { describe, expect, it } from 'vitest';
import { analyzeVision } from '../src/ocr/analyze';
import { compactVision, type CompactPage } from '../src/shared/vision';
import { expectedRubies, load, visionResponse } from './fixtures/vision';

describe.each(['vertical', 'horizontal'] as const)('analyzeVision on the %s page', (name) => {
  const { fx, gt } = load(name);
  const expected = expectedRubies(fx);

  it('fixture sanity: base glyphs spell the ground truth', () => {
    expect(fx.glyphs.filter((g) => g.kind === 'base').map((g) => g.ch).join('')).toBe(gt);
    expect(expected.length).toBe(name === 'vertical' ? 17 : 8);
  });

  it.each(['interleaved', 'ruby-after-line', 'ruby-in-own-block'] as const)('recovers text and furigana (%s)', (ordering) => {
    const page = compactVision(visionResponse(fx, ordering));
    const a = analyzeVision(page);
    expect(a.orientation).toBe(fx.vertical ? 'v' : 'h');
    expect(a.text).toBe(gt);
    expect(a.rubies).toEqual(expected);
    expect(a.stats.ruby).toBe(fx.glyphs.filter((g) => g.kind === 'ruby').length);
    expect(a.lowConf).toEqual([]);
  });

  it('flags characters read with low confidence', () => {
    const doubtful = fx.glyphs.filter((g) => g.kind === 'base')[10];
    const a = analyzeVision(compactVision(visionResponse(fx, 'interleaved', (g) => (g === doubtful ? 0.41 : 0.97))));
    expect(a.lowConf).toEqual([10]);
    expect(a.text[10]).toBe(doubtful.ch);
  });

  it('respects a forced orientation', () => {
    const a = analyzeVision(compactVision(visionResponse(fx, 'interleaved')), { orientation: fx.vertical ? 'v' : 'h' });
    expect(a.text).toBe(gt);
  });
});

describe('analyzeVision edge cases', () => {
  const sym = (t: string, x: number, y: number, s: number, brk = 0): CompactPage['paragraphs'][number][number] => [t, x, y, x + s, y + s, 99, brk];

  it('returns an empty result for an empty page', () => {
    const a = analyzeVision({ w: 0, h: 0, paragraphs: [] });
    expect(a).toMatchObject({ text: '', rubies: [], lowConf: [] });
  });

  it('starts a new line between paragraphs only after a full stop', () => {
    const p1 = [sym('雨', 0, 0, 40), sym('が', 42, 0, 40), sym('降', 84, 0, 40), sym('る', 126, 0, 40), sym('。', 168, 0, 40, 5)];
    const p2 = [sym('傘', 0, 60, 40), sym('を', 42, 60, 40), sym('持', 84, 60, 40), sym('つ', 126, 60, 40, 5)];
    const p3 = [sym('人', 0, 120, 40), sym('が', 42, 120, 40), sym('多', 84, 120, 40), sym('い', 126, 120, 40, 5)];
    const a = analyzeVision({ w: 400, h: 200, paragraphs: [p1, p2, p3] });
    expect(a.text).toBe('雨が降る。\n傘を持つ人が多い');
  });

  it('keeps spaces between Latin words', () => {
    const p = [
      sym('J', 0, 0, 30),
      sym('R', 32, 0, 30, 1),
      sym('L', 80, 0, 30),
      sym('i', 112, 0, 30),
      sym('n', 144, 0, 30),
      sym('e', 176, 0, 30, 1),
      sym('線', 230, 0, 30),
      sym('で', 262, 0, 30),
      sym('行', 294, 0, 30),
      sym('く', 326, 0, 30, 5),
    ];
    expect(analyzeVision({ w: 400, h: 40, paragraphs: [p] }).text).toBe('JR Line線で行く');
  });
});

describe('compactVision', () => {
  it('handles empty or odd responses', () => {
    expect(compactVision(null)).toEqual({ w: 0, h: 0, paragraphs: [] });
    expect(compactVision({})).toEqual({ w: 0, h: 0, paragraphs: [] });
    expect(compactVision({ fullTextAnnotation: { pages: [] } })).toEqual({ w: 0, h: 0, paragraphs: [] });
  });

  it('keeps symbols with boxes, converts confidence and breaks', () => {
    const page = compactVision({
      fullTextAnnotation: {
        pages: [
          {
            width: 100,
            height: 50,
            blocks: [
              {
                paragraphs: [
                  {
                    words: [
                      {
                        symbols: [
                          { text: '本', confidence: 0.931, boundingBox: { vertices: [{ x: 10, y: 5 }, { x: 30, y: 5 }, { x: 30, y: 25 }, { y: 25 }] } },
                          { text: 'x' },
                          {
                            text: '屋',
                            confidence: 0.5,
                            boundingBox: { vertices: [{ x: 32, y: 5 }, { x: 52, y: 6 }, { x: 52, y: 26 }, { x: 31, y: 25 }] },
                            property: { detectedBreak: { type: 'LINE_BREAK' } },
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    });
    expect(page).toEqual({
      w: 100,
      h: 50,
      paragraphs: [
        [
          ['本', 0, 5, 30, 25, 93, 0],
          ['屋', 31, 5, 52, 26, 50, 5],
        ],
      ],
    });
  });
});
