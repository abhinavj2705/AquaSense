import { useEffect, useRef, useState } from 'react';
import type { NetworkMap, TankSeverity } from '../../shared/api/types.ts';
import { focusOn, planeMatrix, project, START, type Camera, type Pt, type Segment } from './geometry.ts';
import { STATES, type State } from './marker.ts';

export interface Point3D {
  id: string;
  name: string;
  at: Pt;
  state: State;
  /** Present only for a sensor with a configured tank. */
  tank?: { level: number | null; severity: TankSeverity } | undefined;
}

/** Drawing units, chosen to read well. They are not real depths or sizes. */
const DEPTH = -34;
const RAISED = 10;
const TANK = { radius: 17, height: 46 };

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export function View3D({ map, segments, points, alerting, selected, segment, flow, onPoint, onSegment }: {
  map: NetworkMap;
  segments: Segment[];
  points: Point3D[];
  alerting: ReadonlySet<string>;
  selected: string | null;
  segment: string | null;
  flow: boolean;
  onPoint: (id: string) => void;
  onSegment: (id: string) => void;
}) {
  const { width, height } = map;
  const [camera, setCamera] = useState<Camera>(START);
  const [buried, setBuried] = useState(true);
  const [move, setMove] = useState(false);
  const svg = useRef<SVGSVGElement>(null);
  const pointers = useRef(new Map<number, Pt>());
  const dragged = useRef(false);

  const change = (f: (c: Camera) => Partial<Camera>) =>
    setCamera((c) => {
      const next = { ...c, ...f(c) };
      return { ...next, pitch: clamp(next.pitch, 0, 1.35), zoom: clamp(next.zoom, 0.6, 4) };
    });

  // A passive React listener cannot stop the page scrolling while zooming.
  useEffect(() => {
    const element = svg.current!;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      change((c) => ({ zoom: c.zoom * (event.deltaY < 0 ? 1.12 : 1 / 1.12) }));
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, []);

  /** Screen pixels to drawing units. */
  const scale = () => width / (svg.current?.clientWidth || width);

  function onMove(event: React.PointerEvent) {
    const last = pointers.current.get(event.pointerId);
    if (!last) return;
    const now: Pt = [event.clientX, event.clientY];
    const dx = now[0] - last[0], dy = now[1] - last[1];
    if (!dragged.current && Math.hypot(dx, dy) < 4) return;
    // Captured only once it is a drag, so a plain click still reaches what was clicked.
    if (!dragged.current) svg.current!.setPointerCapture(event.pointerId);
    dragged.current = true;
    const others = [...pointers.current].filter(([id]) => id !== event.pointerId);
    pointers.current.set(event.pointerId, now);
    if (others.length) {
      const other = others[0]![1];
      const spread = Math.hypot(now[0] - other[0], now[1] - other[1]) / (Math.hypot(last[0] - other[0], last[1] - other[1]) || 1);
      change((c) => ({ zoom: c.zoom * spread, panX: c.panX + (dx * scale()) / 2, panY: c.panY + (dy * scale()) / 2 }));
    } else if (move || event.shiftKey || event.buttons === 2) {
      change((c) => ({ panX: c.panX + dx * scale(), panY: c.panY + dy * scale() }));
    } else {
      change((c) => ({ yaw: c.yaw + dx * 0.008, pitch: c.pitch - dy * 0.006 }));
    }
  }
  const release = (event: React.PointerEvent) => void pointers.current.delete(event.pointerId);
  const pick = (f: () => void) => () => { if (!dragged.current) f(); };
  const keyPick = (f: () => void) => (event: React.KeyboardEvent) => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); f(); }
  };

  const matrix = (z: number) => `matrix(${planeMatrix(camera, width, height, z).join(' ')})`;
  const pipeZ = buried ? DEPTH : RAISED;
  const up = Math.sin(camera.pitch), flat = Math.cos(camera.pitch), s = camera.zoom;
  const focused = points.find((p) => p.id === selected);

  const pipes = (
    <g>
      {[...segments].sort((a, b) => Number(a.main) - Number(b.main)).map((seg) => {
        const cls = `${seg.main ? 'main' : 'sub'}${alerting.has(seg.id) ? ' alerting' : ''}${segment === seg.id ? ' chosen' : ''}`;
        return (
          <g
            key={seg.id}
            className={`tube ${cls}`}
            role="button"
            tabIndex={0}
            aria-label={`${seg.name}${alerting.has(seg.id) ? ', has an open alert' : ''}`}
            onClick={pick(() => onSegment(seg.id))}
            onKeyDown={keyPick(() => onSegment(seg.id))}
          >
            <path d={seg.d} transform={matrix(pipeZ - 5)} className="shade" />
            <path d={seg.d} transform={matrix(pipeZ - 2)} className="side" />
            <path d={seg.d} transform={matrix(pipeZ)} className="top" />
            <path d={seg.d} transform={matrix(pipeZ + 1)} className="water-flow" />
          </g>
        );
      })}
    </g>
  );

  return (
    <>
      <div className="map-bar">
        <div className="row" role="group" aria-label="Camera">
          <button aria-label="Rotate left" onClick={() => change((c) => ({ yaw: c.yaw - 0.3 }))}>⟲</button>
          <button aria-label="Rotate right" onClick={() => change((c) => ({ yaw: c.yaw + 0.3 }))}>⟳</button>
          <button aria-label="Tilt towards top view" onClick={() => change((c) => ({ pitch: c.pitch - 0.2 }))}>▲</button>
          <button aria-label="Tilt towards side view" onClick={() => change((c) => ({ pitch: c.pitch + 0.2 }))}>▼</button>
          <button aria-label="Zoom out" onClick={() => change((c) => ({ zoom: c.zoom / 1.3 }))}>−</button>
          <button aria-label="Zoom in" onClick={() => change((c) => ({ zoom: c.zoom * 1.3 }))}>+</button>
          <button onClick={() => setCamera(START)}>Reset</button>
          <button disabled={!focused} onClick={() => focused && setCamera((c) => focusOn(c, width, height, focused.at, 2.2))}>Focus on point</button>
        </div>
        <div className="row">
          <button aria-pressed={move} onClick={() => setMove(!move)}>Drag moves</button>
          <button aria-pressed={buried} onClick={() => setBuried(!buried)}>Underground cutaway</button>
        </div>
      </div>
      <svg
        ref={svg}
        className={`view3d${flow ? '' : ' paused'}`}
        viewBox={`0 0 ${width} ${height}`}
        aria-label={`Schematic 3D view of ${map.area}`}
        onPointerDown={(e) => { if (pointers.current.size === 0) dragged.current = false; pointers.current.set(e.pointerId, [e.clientX, e.clientY]); }}
        onPointerMove={onMove}
        onPointerUp={release}
        onPointerCancel={release}
        onContextMenu={(e) => e.preventDefault()}
      >
        {buried && pipes}
        <g transform={matrix(0)} className={`ground${buried ? ' see-through' : ''}`}>
          <image href={map.image} width={width} height={height} />
          {/* Cover the sample legend and reading painted on the drawing. */}
          <rect className="patch" x="15" y="4" width="178" height="170" rx="10" />
          <rect className="patch" x="13" y="496" width="244" height="132" rx="10" />
          {map.water.map((d) => <path key={d} d={d} className="water" />)}
        </g>
        {!buried && pipes}
        {/* Far points first, so near ones are drawn over them. */}
        {points
          .map((p) => ({ ...p, foot: project(camera, width, height, p.at, pipeZ), head: project(camera, width, height, p.at, 24) }))
          .sort((a, b) => a.foot[1] - b.foot[1])
          .map((p) => (
            <g
              key={p.id}
              className={`marker ${p.state}${selected === p.id ? ' selected' : ''}`}
              role="button"
              tabIndex={0}
              aria-label={`${p.name}: ${STATES[p.state]}`}
              onClick={pick(() => onPoint(p.id))}
              onKeyDown={keyPick(() => onPoint(p.id))}
            >
              <title>{`${p.name}: ${STATES[p.state]}`}</title>
              {p.tank ? (
                <Tank at={project(camera, width, height, p.at, 0)} rx={TANK.radius * s} ry={TANK.radius * s * flat}
                  tall={TANK.height * s * up} level={p.tank.level} severity={p.tank.severity} />
              ) : (
                <line x1={p.foot[0]} y1={p.foot[1]} x2={p.head[0]} y2={p.head[1]} />
              )}
              <circle cx={p.head[0]} cy={p.head[1] - (p.tank ? TANK.height * s * up * 0.8 : 0)} r={selected === p.id ? 11 : 8} />
              {(selected === p.id || p.state === 'leak' || p.state === 'blocked') && (
                <text x={p.head[0]} y={p.head[1] - (p.tank ? TANK.height * s * up * 0.8 : 0) - 16}>{p.id}</text>
              )}
            </g>
          ))}
      </svg>
      <p className="muted">
        Drag to rotate, pinch or scroll to zoom, two fingers (or “Drag moves”) to move. Schematic 3D: positions come from the flat drawing; depth and thickness are illustrative, not measured.
      </p>
    </>
  );
}

function Tank({ at: [x, y], rx, ry, tall, level, severity }: {
  at: Pt; rx: number; ry: number; tall: number; level: number | null; severity: TankSeverity;
}) {
  const body = (h: number) =>
    `M${x - rx} ${y - h} L${x - rx} ${y} A${rx} ${ry} 0 0 0 ${x + rx} ${y} L${x + rx} ${y - h} Z`;
  const fill = tall * ((level ?? 0) / 100);
  return (
    <g className={`tank3d ${severity}`}>
      {level !== null && <path d={body(fill)} className="fill" />}
      {level !== null && <ellipse cx={x} cy={y - fill} rx={rx} ry={ry} className="fill" />}
      <path d={body(tall)} className="shell" />
      <ellipse cx={x} cy={y - tall} rx={rx} ry={ry} className="shell" />
    </g>
  );
}
