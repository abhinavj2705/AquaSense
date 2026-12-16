import { useEffect, useState } from 'react';
import { api } from '../shared/api/index.ts';
import { Icon } from '../shared/components/icons.tsx';
import { PAGE_LABELS, ROUTES_FOR, type Role } from '../shared/lib/access.ts';

interface Hit { id: string; title: string; kind: string; href: string }

/** Finds pages, zones, sensors and complaints this role can already open. */
export function Search({ role }: { role: Role }) {
  const [text, setText] = useState('');
  const [records, setRecords] = useState<Hit[] | null>(null);
  const [wanted, setWanted] = useState(false);
  const pages = ROUTES_FOR[role];

  useEffect(() => {
    if (!wanted) return;
    const operations = pages.includes('zones');
    const complaintsAt = pages.includes('complaints') ? '#/complaints' : '#/home';
    void Promise.allSettled([
      operations ? api.zones({ limit: 100 }) : Promise.resolve({ data: [] }),
      operations ? api.sensors({ limit: 100 }) : Promise.resolve({ data: [] }),
      api.complaints(),
    ]).then(([zones, sensors, complaints]) => {
      setRecords([
        ...(zones.status === 'fulfilled' ? zones.value.data : []).map((z) => ({ id: z.id, title: z.name, kind: 'Zone', href: '#/zones' })),
        ...(sensors.status === 'fulfilled' ? sensors.value.data : []).map((s) => ({ id: s.id, title: `${s.name} · ${s.deviceId}`, kind: 'Sensor', href: '#/sensors' })),
        ...(complaints.status === 'fulfilled' ? complaints.value.data : []).map((c) => ({ id: c.id, title: `${c.location} · ${c.zoneName}`, kind: 'Complaint', href: complaintsAt })),
      ]);
    });
  }, [wanted, pages]);

  const query = text.trim().toLowerCase();
  const hits = query
    ? [
        ...pages.map((p) => ({ id: p, title: PAGE_LABELS[p], kind: 'Page', href: `#/${p}` })),
        ...(records ?? []),
      ].filter((h) => h.title.toLowerCase().includes(query)).slice(0, 8)
    : [];

  return (
    <div className="search" onKeyDown={(e) => e.key === 'Escape' && setText('')}>
      <input type="search" aria-label="Search" placeholder="Search…" value={text}
        onFocus={() => setWanted(true)} onChange={(e) => setText(e.target.value)} />
      <Icon name="search" size={14} />
      {query && (
        <div className="panel">
          {hits.map((h) => (
            <a key={`${h.kind}-${h.id}`} className="result" href={h.href} onClick={() => setText('')}>
              <span>{h.title}</span>
              <small>{h.kind}</small>
            </a>
          ))}
          {hits.length === 0 && <p className="muted">{records ? 'No matches.' : 'Searching…'}</p>}
        </div>
      )}
    </div>
  );
}
