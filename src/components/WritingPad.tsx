import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { checkStroke, type StrokeCheck } from '../kanji/match';
import { samplePath, type Pt } from '../kanji/path';

export interface WritingResult {
  strokes: number;
  /** strokes that needed more than one try */
  mistakes: number;
  /** strokes shown as a hint or drawn for the user */
  hints: number;
  /** strokes right on the first try */
  firstTry: number;
}

interface Props {
  strokes: string[];
  /** trace: the kanji shows faintly underneath; memory: blank grid */
  mode: 'trace' | 'memory';
  size?: number;
  onDone?: (r: WritingResult) => void;
}

const HINT_AFTER = 2;
const GIVE_AFTER = 4;

/** Write a kanji stroke by stroke with a finger; each stroke is checked in order. */
export default function WritingPad({ strokes, mode, size = 280, onDone }: Props) {
  const { t } = useTranslation();
  const svgRef = useRef<SVGSVGElement>(null);
  const [index, setIndex] = useState(0);
  const [ink, setInk] = useState<Pt[] | null>(null);
  const [wrong, setWrong] = useState<Pt[] | null>(null);
  const [misses, setMisses] = useState(0);
  const [hint, setHint] = useState(0); // bumps to replay the hint animation
  const [feedback, setFeedback] = useState<StrokeCheck['reason'] | 'ok' | null>(null);
  const stats = useRef({ mistakes: 0, hints: 0, firstTry: 0 });
  const drawing = useRef<Pt[] | null>(null);
  const done = index >= strokes.length;

  const reset = useCallback(() => {
    setIndex(0);
    setInk(null);
    setWrong(null);
    setMisses(0);
    setHint(0);
    setFeedback(null);
    stats.current = { mistakes: 0, hints: 0, firstTry: 0 };
  }, []);

  useEffect(reset, [strokes, mode, reset]);

  const advance = useCallback(
    (byHint: boolean) => {
      if (byHint) stats.current.hints++;
      const next = index + 1;
      setIndex(next);
      setMisses(0);
      setHint(0);
      if (next >= strokes.length) {
        const s = stats.current;
        onDone?.({ strokes: strokes.length, mistakes: s.mistakes, hints: s.hints, firstTry: s.firstTry });
      }
    },
    [index, strokes.length, onDone],
  );

  const toGrid = (e: ReactPointerEvent): Pt => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * 109, y: ((e.clientY - r.top) / r.height) * 109 };
  };

  const onDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (done) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drawing.current = [toGrid(e)];
    setInk(drawing.current);
    setWrong(null);
  };
  const onMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const pts = drawing.current;
    if (!pts) return;
    const p = toGrid(e);
    const last = pts[pts.length - 1];
    if (Math.hypot(p.x - last.x, p.y - last.y) < 0.6) return;
    pts.push(p);
    setInk([...pts]);
  };
  const onUp = () => {
    const pts = drawing.current;
    drawing.current = null;
    setInk(null);
    if (!pts || done) return;
    const res = checkStroke(pts, strokes[index], { maxDistance: mode === 'trace' ? 16 : 20, later: strokes.slice(index + 1) });
    if (res.ok) {
      if (misses === 0) stats.current.firstTry++;
      setFeedback('ok');
      advance(false);
      return;
    }
    setFeedback(res.reason ?? 'far');
    setWrong(pts);
    if (misses === 0) stats.current.mistakes++;
    const m = misses + 1;
    setMisses(m);
    if (m >= GIVE_AFTER) advance(true);
    else if (m >= HINT_AFTER) {
      if (m === HINT_AFTER) stats.current.hints++;
      setHint((h) => h + 1);
    }
  };

  const showHint = () => {
    if (done) return;
    if (hint === 0) stats.current.hints++;
    setHint((h) => h + 1);
  };

  const start = !done ? samplePath(strokes[index], 2)[0] : null;
  const line = (pts: Pt[]) => 'M' + pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join('L');
  const message = done
    ? t('practice.done', { ok: stats.current.firstTry, total: strokes.length, count: strokes.length })
    : feedback === 'ok'
      ? t('practice.good')
      : feedback
        ? t(`practice.${feedback}`)
        : t(mode === 'trace' ? 'practice.traceHint' : 'practice.memoryHint');

  return (
    <div className="writing">
      <svg
        ref={svgRef}
        className={`writing-pad ${mode}`}
        viewBox="0 0 109 109"
        width={size}
        height={size}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        role="img"
        aria-label={t('practice.title')}
        data-stroke={index}
      >
        <rect x="0.5" y="0.5" width="108" height="108" rx="6" className="so-frame" />
        <path d="M54.5 2V107M2 54.5H107" className="so-guide" />
        {mode === 'trace' && strokes.map((d, i) => <path key={`t${i}`} d={d} className="so-ghost trace" />)}
        {strokes.slice(0, index).map((d, i) => (
          <path key={`d${i}`} d={d} className="so-stroke done" />
        ))}
        {hint > 0 && !done && <path key={`h${hint}`} d={strokes[index]} pathLength={1} className="so-stroke hint anim" />}
        {mode === 'trace' && start && <circle cx={start.x} cy={start.y} r={2.6} className="start-dot" />}
        {wrong && <path d={line(wrong)} className="ink wrong" />}
        {ink && ink.length > 1 && <path d={line(ink)} className="ink" />}
      </svg>
      <div className={`writing-msg ${feedback === 'ok' || done ? 'good' : feedback ? 'bad' : ''}`} role="status">
        {message}
      </div>
      <div className="row" style={{ justifyContent: 'center' }}>
        <span className="small muted">
          {Math.min(index + (done ? 0 : 1), strokes.length)} / {strokes.length}
        </span>
        {!done && (
          <button className="btn small ghost" onClick={showHint}>
            {t('practice.showStroke')}
          </button>
        )}
        <button className="btn small ghost" onClick={reset}>
          {t('practice.restart')}
        </button>
      </div>
    </div>
  );
}
