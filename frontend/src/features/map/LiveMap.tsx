import { useState } from 'react';
import { api } from '../../shared/api/index.ts';
import type { NetworkMap } from '../../shared/api/types.ts';
import { Async, Card, PageHeader } from '../../shared/components/ui.tsx';
import { formatAge, formatNumber } from '../../shared/lib/format.ts';
import { useApi } from '../../shared/lib/useApi.ts';
import { markerState, STATES, type State } from './marker.ts';

export function LiveMap() {
  const map = useApi(api.networkMap, '', 0);
  return (
    <>
      <PageHeader title="Live map" subtitle="Tap a point on the network to see what is known about it" />
      <Async result={map}>{({ data }) => <Schematic map={data} />}</Async>
    </>
  );
}

function Schematic({ map }: { map: NetworkMap }) {
  const sensors = useApi(() => api.sensors({ limit: 100 }));
  const alerts = useApi(() => api.alerts({ limit: 100 }));
  const readings = useApi(() => api.readings({ limit: 100 }));
  const [zoom, setZoom] = useState(1);
  const [flow, setFlow] = useState(true);
  const [only, setOnly] = useState<State | null>(null);
  const [picked, setPicked] = useState<string | null>(null);

  const points = map.markers.map((m) => ({
    ...m,
    ...markerState(m.id, sensors.data?.data ?? [], alerts.data?.data ?? [], readings.data?.data ?? []),
  }));
  const current = points.find((p) => p.id === picked) ?? points.find((p) => p.state === 'leak') ?? points[0];
  const count = (s: State) => points.filter((p) => p.state === s).length;

  return (
    <div className="map-layout">
      <section className="card map-card">
        <div className="map-bar">
          <div className="row" role="group" aria-label="Show only">
            {(Object.keys(STATES) as State[]).map((s) => (
              <button key={s} className="key-chip" aria-pressed={only === s} onClick={() => setOnly(only === s ? null : s)}>
                <i className={`pin ${s}`} /> {STATES[s]} <strong>{count(s)}</strong>
              </button>
            ))}
          </div>
          <div className="row">
            <button onClick={() => setFlow(!flow)} aria-pressed={!flow}>{flow ? 'Pause flow' : 'Play flow'}</button>
            <button aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setZoom(zoom - 0.5)}>−</button>
            <button aria-label="Zoom in" disabled={zoom >= 3} onClick={() => setZoom(zoom + 0.5)}>+</button>
          </div>
        </div>
        <div className="map-viewport">
          <div className="map-stage" style={{ width: `${zoom * 100}%`, aspectRatio: `${map.width} / ${map.height}` }}>
            <img src={map.image} alt={`Schematic water network of ${map.area}`} />
            <svg viewBox={`0 0 ${map.width} ${map.height}`} preserveAspectRatio="none" aria-hidden="true" className={flow ? '' : 'paused'}>
              {/* The drawing has a sample legend and reading baked in; cover them so only real values show. */}
              <rect className="patch" x="15" y="4" width="178" height="170" rx="10" />
              <rect className="patch" x="13" y="496" width="244" height="132" rx="10" />
              {map.water.map((d) => <path key={d} d={d} className="water" />)}
              {map.main.map((d) => <path key={d} d={d} className="pipe main" />)}
              {map.sub.map((d) => <path key={d} d={d} className="pipe sub" />)}
            </svg>
            {points.filter((p) => !only || p.state === only).map((p) => (
              <button
                key={p.id}
                className={`pin ${p.state}${current?.id === p.id ? ' selected' : ''}`}
                style={{ left: `${p.x}%`, top: `${p.y}%` }}
                aria-label={`${p.name}: ${STATES[p.state]}`}
                title={`${p.name}: ${STATES[p.state]}`}
                onClick={() => setPicked(p.id)}
              />
            ))}
          </div>
        </div>
        <p className="muted">{map.area}. Reference layout: positions are approximate, symbols drawn on the picture are not live status, and no physical sensors are connected.</p>
      </section>

      {current && (
        <Card title={current.name}>
          <p className="row"><i className={`pin ${current.state}`} /> <strong>{STATES[current.state]}</strong></p>
          <dl className="facts">
            <div><dt className="muted">Flow</dt><dd>{current.reading ? `${formatNumber(current.reading.flowRate)} L/min` : '—'}</dd></div>
            <div><dt className="muted">Pressure</dt><dd>{current.reading ? `${formatNumber(current.reading.pressure)} bar` : '—'}</dd></div>
            <div><dt className="muted">Last reading</dt><dd>{current.reading ? formatAge(current.reading.ingestedAt) : '—'}</dd></div>
            <div><dt className="muted">Zone</dt><dd>{current.sensor?.zoneName ?? '—'}</dd></div>
          </dl>
          {current.alert && <p><a href={`#/alerts/${current.alert.id}`}>Open the alert →</a></p>}
          {!current.sensor && (
            <p className="muted">
              No sensor is registered here. Register one with device ID <code>{current.id}</code> on the{' '}
              <a href="#/sensors">Sensors</a> page to link it.
            </p>
          )}
          <label className="field">
            <span>Jump to a point</span>
            <select value={current.id} onChange={(e) => { setOnly(null); setPicked(e.target.value); }}>
              {points.map((p) => <option key={p.id} value={p.id}>{p.name} · {STATES[p.state]}</option>)}
            </select>
          </label>
        </Card>
      )}
    </div>
  );
}
