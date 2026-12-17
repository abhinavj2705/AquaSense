import { useMemo, useRef, useState } from 'react';
import { api } from '../../shared/api/index.ts';
import type { NetworkMap } from '../../shared/api/types.ts';
import { Async, PageHeader } from '../../shared/components/ui.tsx';
import { useApi } from '../../shared/lib/useApi.ts';
import { isSimulated } from '../simulator/simulator.ts';
import { SimulatedTag } from '../simulator/SimulatedTag.tsx';
import { Tanks } from '../tanks/Tanks.tsx';
import { tankStatuses } from '../tanks/tanks.ts';
import { nearestSegment, segments as toSegments } from './geometry.ts';
import { PointInspector, SegmentInspector, type Inspected } from './Inspector.tsx';
import { markerState, STATES, type State } from './marker.ts';
import { View3D } from './View3D.tsx';

export function LiveMap() {
  const map = useApi(api.networkMap, '', 0);
  return (
    <>
      <PageHeader title="Live map" subtitle="Tap a point or a pipe to inspect it" />
      <Async result={map}>{({ data }) => <Network map={data} />}</Async>
    </>
  );
}

function Network({ map }: { map: NetworkMap }) {
  const sensors = useApi(() => api.sensors({ limit: 100 }));
  const alerts = useApi(() => api.alerts({ limit: 100 }));
  const readings = useApi(() => api.readings({ limit: 100 }));
  const [mode, setMode] = useState<'2d' | '3d'>('2d');
  const [zoom, setZoom] = useState(1);
  const [flow, setFlow] = useState(true);
  const [only, setOnly] = useState<State | null>(null);
  const [layers, setLayers] = useState({ main: true, sub: true, water: true });
  const [picked, setPicked] = useState<string | null>(null);
  const [segmentId, setSegment] = useState<string | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const segments = useMemo(() => toSegments(map.main, map.sub), [map]);

  const allSensors = sensors.data?.data ?? [];
  const allAlerts = alerts.data?.data ?? [];
  const allReadings = readings.data?.data ?? [];
  const points: Inspected[] = map.markers.map((m) => ({
    id: m.id,
    name: m.name,
    at: [(m.x / 100) * map.width, (m.y / 100) * map.height],
    ...markerState(m.id, allSensors, allAlerts, allReadings),
  }));
  const trouble = points.filter((p) => p.state === 'blocked' || p.state === 'leak');
  const current = points.find((p) => p.id === picked) ?? trouble[0] ?? points[0];
  const segment = segments.find((s) => s.id === segmentId);
  const alerting = new Set(trouble.map((p) => nearestSegment(p.at, segments)?.id ?? ''));
  const tanks = tankStatuses(allSensors, allReadings, allAlerts);
  const shown = points.filter((p) => !only || p.state === only);
  const count = (s: State) => points.filter((p) => p.state === s).length;
  const select = (id: string) => { setOnly(null); setSegment(null); setPicked(id); };

  /** Zooms in on a point and scrolls it to the middle. */
  function focus() {
    if (!current) return;
    setZoom(2);
    requestAnimationFrame(() => {
      const box = viewport.current;
      if (!box) return;
      box.scrollTo({
        left: (current.at[0] / map.width) * box.scrollWidth - box.clientWidth / 2,
        top: (current.at[1] / map.height) * box.scrollHeight - box.clientHeight / 2,
        behavior: 'smooth',
      });
    });
  }

  return (
    <>
      {allReadings.some((r) => isSimulated(r.clientReadingId)) && (
        <p className="notice"><SimulatedTag /> DEMO: readings shown here are simulated, not measurements.</p>
      )}
      <div className="map-layout">
        <section className="card map-card">
          <div className="map-bar">
            <div className="row view-switch" role="group" aria-label="View">
              <button aria-pressed={mode === '2d'} onClick={() => setMode('2d')}>2D map</button>
              <button aria-pressed={mode === '3d'} onClick={() => setMode('3d')}>3D view</button>
            </div>
            <div className="row">
              <button onClick={() => setFlow(!flow)} aria-pressed={!flow}>{flow ? 'Pause flow' : 'Play flow'}</button>
              {mode === '2d' && (
                <>
                  <button aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setZoom(zoom - 0.5)}>−</button>
                  <button aria-label="Zoom in" disabled={zoom >= 3} onClick={() => setZoom(zoom + 0.5)}>+</button>
                  <button onClick={() => { setZoom(1); viewport.current?.scrollTo(0, 0); }}>Reset</button>
                  <button onClick={focus}>Focus on point</button>
                </>
              )}
            </div>
          </div>
          <div className="row" role="group" aria-label="Legend and filters">
            {(Object.keys(STATES) as State[]).map((s) => (
              <button key={s} className="key-chip" aria-pressed={only === s} onClick={() => setOnly(only === s ? null : s)}>
                <i className={`pin ${s}`} /> {STATES[s]} <strong>{count(s)}</strong>
              </button>
            ))}
            {mode === '2d' && (['main', 'sub', 'water'] as const).map((key) => (
              <label key={key} className="check">
                <input type="checkbox" checked={layers[key]} onChange={() => setLayers({ ...layers, [key]: !layers[key] })} />
                {{ main: 'Main lines', sub: 'Branches', water: 'Water bodies' }[key]}
              </label>
            ))}
          </div>

          {mode === '3d' ? (
            <View3D
              map={map}
              segments={segments}
              alerting={alerting}
              selected={segment ? null : current?.id ?? null}
              segment={segmentId}
              flow={flow}
              onPoint={select}
              onSegment={setSegment}
              points={shown.map((p) => {
                const tank = tanks.find((t) => t.sensor.id === p.sensor?.id);
                return { id: p.id, name: p.name, at: p.at, state: p.state, tank: tank && { level: tank.level, severity: tank.severity } };
              })}
            />
          ) : (
            <div
              className="map-viewport"
              ref={viewport}
              // Touch already pans by scrolling; this adds click-and-drag for a mouse.
              onPointerDown={(e) => { if (e.pointerType === 'mouse') drag.current = { x: e.clientX, y: e.clientY }; }}
              onPointerMove={(e) => {
                if (!drag.current || e.buttons !== 1) return;
                viewport.current!.scrollBy(drag.current.x - e.clientX, drag.current.y - e.clientY);
                drag.current = { x: e.clientX, y: e.clientY };
              }}
              onPointerUp={() => (drag.current = null)}
            >
              <div className="map-stage" style={{ width: `${zoom * 100}%`, aspectRatio: `${map.width} / ${map.height}` }}>
                <img src={map.image} alt={`Schematic water network of ${map.area}`} draggable={false} />
                <svg viewBox={`0 0 ${map.width} ${map.height}`} preserveAspectRatio="none" className={flow ? '' : 'paused'}>
                  {/* The drawing has a sample legend and reading baked in; cover them so only real values show. */}
                  <rect className="patch" x="15" y="4" width="178" height="170" rx="10" />
                  <rect className="patch" x="13" y="496" width="244" height="132" rx="10" />
                  {layers.water && map.water.map((d) => <path key={d} d={d} className="water" />)}
                  {segments.filter((s) => layers[s.main ? 'main' : 'sub']).map((s) => (
                    <g key={s.id} className={`${alerting.has(s.id) ? 'alerting' : ''} ${segmentId === s.id ? 'chosen' : ''}`}>
                      {(alerting.has(s.id) || segmentId === s.id) && <path d={s.d} className="halo" />}
                      <path d={s.d} className={`pipe ${s.main ? 'main' : 'sub'}`} />
                      <path
                        d={s.d}
                        className="hit"
                        role="button"
                        tabIndex={0}
                        aria-label={s.name}
                        onClick={() => setSegment(s.id)}
                        onKeyDown={(e) => { if (e.key === 'Enter') setSegment(s.id); }}
                      />
                    </g>
                  ))}
                </svg>
                {shown.map((p) => (
                  <button
                    key={p.id}
                    className={`pin ${p.state}${!segment && current?.id === p.id ? ' selected' : ''}${p.sensor?.tank ? ' is-tank' : ''}`}
                    style={{ left: `${(p.at[0] / map.width) * 100}%`, top: `${(p.at[1] / map.height) * 100}%` }}
                    aria-label={`${p.name}: ${STATES[p.state]}${p.sensor?.tank ? ', holding tank' : ''}`}
                    title={`${p.name}: ${STATES[p.state]}${p.sensor?.tank ? ' (holding tank)' : ''}`}
                    onClick={() => select(p.id)}
                  />
                ))}
              </div>
            </div>
          )}
          <p className="muted">
            {map.area}. Reference layout: positions are approximate, symbols drawn on the picture are not live status, square points are tanks, and no physical sensors are connected.
          </p>
        </section>

        {segment ? (
          <SegmentInspector segment={segment} segments={segments} points={points} onPoint={select} onClose={() => setSegment(null)} />
        ) : (
          current && (
            <PointInspector point={current} points={points} segments={segments} alerts={allAlerts} onPoint={select} onSegment={setSegment} />
          )
        )}
      </div>
      <Tanks sensors={allSensors} readings={allReadings} alerts={allAlerts} />
    </>
  );
}
