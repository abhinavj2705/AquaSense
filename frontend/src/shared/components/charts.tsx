import { useLayoutEffect, useRef, useState } from 'react';
import { formatNumber, niceMax } from '../lib/format.ts';

export interface Point {
  label: string;
  value: number;
  /** Epoch ms. When every point has one, the x axis is true to time. */
  t?: number;
}

const HEIGHT = 240;
const PAD = { top: 16, right: 16, bottom: 28, left: 48 };

/** One series against an optional dashed limit line. One y axis, hover readout, table view. */
export function LineChart({ title, unit, points, limit, gapMs = Infinity }: {
  title: string;
  unit: string;
  points: Point[];
  limit?: { value: number; label: string };
  /** The line breaks across silences longer than this, instead of joining them. */
  gapMs?: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);

  useLayoutEffect(() => {
    // Measure before the first paint: the observer can report late, and a guessed width overflows phones.
    setWidth(box.current!.clientWidth);
    const observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  const max = niceMax(Math.max(...points.map((p) => p.value), limit?.value ?? 0));
  const inner = { w: Math.max(1, width - PAD.left - PAD.right), h: HEIGHT - PAD.top - PAD.bottom };
  const first = points[0]?.t;
  const span = (points.at(-1)?.t ?? 0) - (first ?? 0);
  const timed = first !== undefined && span > 0;
  const fraction = (i: number) =>
    points.length === 1 ? 0.5 : timed ? (points[i]!.t! - first) / span : i / (points.length - 1);
  const x = (i: number) => PAD.left + fraction(i) * inner.w;
  const breaks = (i: number) => i === 0 || (timed && points[i]!.t! - points[i - 1]!.t! > gapMs);
  /** A point with a gap on both sides has no line, so it needs a dot. */
  const alone = (i: number) => breaks(i) && (i === points.length - 1 || breaks(i + 1));
  const y = (v: number) => PAD.top + inner.h - (v / max) * inner.h;
  const path = points.map((p, i) => `${breaks(i) ? 'M' : 'L'}${x(i)},${y(p.value)}`).join('');
  const shown = hover !== null ? points[hover] : points.at(-1);

  return (
    <div className="chart">
      <p className="chart-readout muted">
        {shown && <><strong>{formatNumber(shown.value)} {unit}</strong> · {shown.label}</>}
      </p>
      <div ref={box}>
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={title}
          onPointerLeave={() => setHover(null)}
          onPointerMove={(event) => {
            const ratio = (event.clientX - event.currentTarget.getBoundingClientRect().left - PAD.left) / inner.w;
            let nearest = 0;
            points.forEach((_, i) => {
              if (Math.abs(fraction(i) - ratio) < Math.abs(fraction(nearest) - ratio)) nearest = i;
            });
            setHover(nearest);
          }}
        >
          {[0, 0.25, 0.5, 0.75, 1].map((f) => (
            <g key={f}>
              <line className="grid" x1={PAD.left} x2={width - PAD.right} y1={y(max * f)} y2={y(max * f)} />
              <text x={PAD.left - 8} y={y(max * f) + 4} textAnchor="end">{formatNumber(max * f)}</text>
            </g>
          ))}
          {limit && (
            <g>
              <line className="limit" x1={PAD.left} x2={width - PAD.right} y1={y(limit.value)} y2={y(limit.value)} />
              <text x={width - PAD.right} y={y(limit.value) - 6} textAnchor="end">
                {limit.label} {formatNumber(limit.value)} {unit}
              </text>
            </g>
          )}
          <path className="series" d={path} />
          {hover !== null && <line className="crosshair" x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + inner.h} />}
          {points.map((p, i) => (
            (i === hover || alone(i)) && <circle key={i} className="dot" cx={x(i)} cy={y(p.value)} r={5} />
          ))}
          <text x={PAD.left} y={HEIGHT - 8}>Oldest</text>
          <text x={width - PAD.right} y={HEIGHT - 8} textAnchor="end">Newest</text>
        </svg>
      </div>
      <details>
        <summary className="muted">View as table</summary>
        <div className="table-wrap short">
          <table>
            <thead><tr><th>Time</th><th>{title} ({unit})</th></tr></thead>
            <tbody>
              {points.map((p, i) => <tr key={i}><td>{p.label}</td><td>{formatNumber(p.value)}</td></tr>)}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

/** Stored readings per time slot, abnormal ones stacked on top. */
export function CountChart({ slots }: { slots: { label: string; normal: number; abnormal: number }[] }) {
  const max = niceMax(Math.max(...slots.map((s) => s.normal + s.abnormal)));
  const percent = (n: number) => `${(n / max) * 100}%`;
  return (
    <div className="chart">
      <p className="legend muted"><span className="key normal" /> Normal <span className="key abnormal" /> Abnormal · tallest scale {formatNumber(max)}</p>
      <div className="columns" role="img" aria-label="Readings per time slot">
        {slots.map((s) => (
          <div key={s.label} title={`${s.label}: ${s.normal} normal, ${s.abnormal} abnormal`}>
            <span className="abnormal" style={{ height: percent(s.abnormal) }} />
            <span className="normal" style={{ height: percent(s.normal) }} />
          </div>
        ))}
      </div>
      <p className="axis muted"><span>{slots[0]?.label}</span><span>{slots.at(-1)?.label}</span></p>
      <details>
        <summary className="muted">View as table</summary>
        <div className="table-wrap short">
          <table>
            <thead><tr><th>Slot start</th><th>Normal</th><th>Abnormal</th></tr></thead>
            <tbody>
              {slots.map((s) => <tr key={s.label}><td>{s.label}</td><td>{s.normal}</td><td>{s.abnormal}</td></tr>)}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
