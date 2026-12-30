import { useMemo } from 'react';
import { pathPoints, polylineLength } from '../kanji/path';

interface Props {
  strokes: string[];
  numbers?: [number, number][];
  /** pixel size of the square */
  size?: number;
  /** animate the strokes in order; changing `run` replays */
  animate?: boolean;
  run?: number;
  /** show only the first `upTo` strokes (step by step); the last one is marked */
  upTo?: number;
  showNumbers?: boolean;
  /** strokes drawn in the accent color (a component) */
  highlight?: number[];
  /** seconds per 100 grid units of stroke */
  speed?: number;
  label?: string;
}

/** A kanji drawn from its KanjiVG strokes, animated in writing order or step by step. */
export default function StrokeOrder({
  strokes,
  numbers = [],
  size = 220,
  animate = true,
  run = 0,
  upTo,
  showNumbers = false,
  highlight,
  speed = 0.9,
  label,
}: Props) {
  const timing = useMemo(() => {
    let t = 0.15;
    return strokes.map((d) => {
      const len = polylineLength(pathPoints(d, 6));
      const dur = Math.max(0.22, (len / 100) * speed);
      const out = { delay: t, dur };
      t += dur + 0.12;
      return out;
    });
  }, [strokes, speed]);
  const hl = new Set(highlight ?? []);
  const visible = upTo ?? strokes.length;
  return (
    <svg
      key={run}
      className="stroke-order"
      viewBox="0 0 109 109"
      width={size}
      height={size}
      role="img"
      aria-label={label}
    >
      <rect x="0.5" y="0.5" width="108" height="108" rx="6" className="so-frame" />
      <path d="M54.5 2V107M2 54.5H107" className="so-guide" />
      {strokes.map((d, i) => (
        <path key={`g${i}`} d={d} className="so-ghost" />
      ))}
      {strokes.map((d, i) => {
        if (i >= visible) return null;
        const cls = ['so-stroke', hl.has(i) ? 'hl' : '', upTo !== undefined && i === visible - 1 ? 'current' : '']
          .filter(Boolean)
          .join(' ');
        const style = animate && upTo === undefined ? { animationDelay: `${timing[i].delay}s`, animationDuration: `${timing[i].dur}s` } : undefined;
        return <path key={`s${i}`} d={d} pathLength={1} className={cls + (style ? ' anim' : '')} style={style} />;
      })}
      {showNumbers &&
        numbers.slice(0, visible).map(([x, y], i) => (
          <text key={`n${i}`} x={x} y={y} className="so-num">
            {i + 1}
          </text>
        ))}
    </svg>
  );
}
