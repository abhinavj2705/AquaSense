import type { Alert } from '../../shared/api/types.ts';
import { Card } from '../../shared/components/ui.tsx';
import { formatAge, formatNumber, formatTime } from '../../shared/lib/format.ts';
import { KIND_LABELS, SEVERITY_LABELS, why } from '../alerts/kinds.ts';
import { nearestSegment, type Segment } from './geometry.ts';
import { markerState, STATES } from './marker.ts';

export type Inspected = { id: string; name: string; at: [number, number] } & ReturnType<typeof markerState>;

const NA = 'Not available';

export function PointInspector({ point, points, segments, alerts, onPoint, onSegment }: {
  point: Inspected;
  points: Inspected[];
  segments: Segment[];
  alerts: Alert[];
  onPoint: (id: string) => void;
  onSegment: (id: string) => void;
}) {
  const segment = nearestSegment(point.at, segments);
  const history = point.sensor ? alerts.filter((a) => a.sensorId === point.sensor!.id) : [];
  const active = history.filter((a) => a.status !== 'resolved');
  const distance = (p: Inspected) => Math.hypot(p.at[0] - point.at[0], p.at[1] - point.at[1]);
  const nearby = points.filter((p) => p.id !== point.id).sort((a, b) => distance(a) - distance(b)).slice(0, 4);
  const reading = point.reading;
  const waiting = point.sensor ? 'Awaiting telemetry' : NA;

  return (
    <Card title={point.name}>
      <p className="row"><i className={`pin ${point.state}`} /> <strong>{STATES[point.state]}</strong></p>
      <dl className="facts">
        {([
          ['Sensor ID', point.id],
          ['Zone', point.sensor?.zoneName ?? NA],
          ['Flow', reading ? `${formatNumber(reading.flowRate)} L/min` : waiting],
          ['Pressure', reading ? `${formatNumber(reading.pressure)} bar` : waiting],
          ...(point.sensor?.tank
            ? [
                ['Tank level', reading?.tankLevelPct == null ? waiting : `${formatNumber(reading.tankLevelPct)}%`],
                ['Downstream flow', reading?.downstreamFlowRate == null ? waiting : `${formatNumber(reading.downstreamFlowRate)} L/min`],
              ]
            : []),
          ['Last reading', reading ? formatAge(reading.ingestedAt) : waiting],
        ] as [string, string][]).map(([term, value]) => (
          <div key={term}><dt className="muted">{term}</dt><dd>{value}</dd></div>
        ))}
      </dl>
      {segment && (
        <p>On the drawing: <button className="link" onClick={() => onSegment(segment.id)}>{segment.name}</button></p>
      )}
      {active.map((a) => (
        <div key={a.id} className={`notice ${a.severity === 'warning' ? '' : 'critical'}`}>
          <strong>{KIND_LABELS[a.kind]}{a.severity && ` · ${SEVERITY_LABELS[a.severity]}`}</strong>
          <br />{why(a)}
          <br /><a href={`#/alerts/${a.id}`}>Open the alert →</a>
        </div>
      ))}
      {history.length > 0 && (
        <details>
          <summary>Incident history ({history.length})</summary>
          <ul className="plain">
            {history.map((a) => (
              <li key={a.id}><a href={`#/alerts/${a.id}`}>{KIND_LABELS[a.kind]}</a> · {a.status} · {formatTime(a.createdAt)}</li>
            ))}
          </ul>
        </details>
      )}
      {!point.sensor && (
        <p className="muted">
          No sensor is registered here. Register one with device ID <code>{point.id}</code> on the{' '}
          <a href="#/sensors">Sensors</a> page to link it.
        </p>
      )}
      <p className="muted">Nearby on the drawing</p>
      <div className="choices">
        {nearby.map((p) => (
          <button key={p.id} onClick={() => onPoint(p.id)}><i className={`pin ${p.state}`} /> {p.id}</button>
        ))}
      </div>
      <label className="field">
        <span>Jump to a point</span>
        <select value={point.id} onChange={(e) => onPoint(e.target.value)}>
          {points.map((p) => <option key={p.id} value={p.id}>{p.name} · {STATES[p.state]}</option>)}
        </select>
      </label>
    </Card>
  );
}

export function SegmentInspector({ segment, points, segments, onPoint, onClose }: {
  segment: Segment;
  points: Inspected[];
  segments: Segment[];
  onPoint: (id: string) => void;
  onClose: () => void;
}) {
  const on = points.filter((p) => nearestSegment(p.at, segments)?.id === segment.id);
  return (
    <Card title={segment.name}>
      <p className="muted">{segment.main ? 'Main' : 'Secondary'} pipeline on the drawing. Diameter, depth and length are not available.</p>
      {on.length === 0 ? (
        <p>No marked points on this line.</p>
      ) : (
        <ul className="plain">
          {on.map((p) => (
            <li key={p.id}>
              <button className="link" onClick={() => onPoint(p.id)}>{p.name}</button> · {STATES[p.state]}
            </li>
          ))}
        </ul>
      )}
      <button onClick={onClose}>Back to the selected point</button>
    </Card>
  );
}
