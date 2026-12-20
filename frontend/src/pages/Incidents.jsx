import { useState } from 'react';
import { useLiveData } from '../context/LiveData';
import Card from '../components/Card';
import IncidentList from '../components/IncidentList';
import Loading from '../components/Loading';
import Pager from '../components/Pager';
import { clock, levelLabel, mmss, typeLabel } from '../lib/format';

const TYPES = [
  ['all', 'All', () => true],
  ['near', 'Near-misses', (e) => e.type === 'stop'],
  ['falls', 'Falls', (e) => ['fall', 'sos', 'recovered', 'hold'].includes(e.type)],
  ['slow', 'Slowdowns', (e) => ['slow', 'obstacle', 'resume', 'accel'].includes(e.type)],
  ['faults', 'Equipment', (e) => ['fault', 'battery', 'vehicle-battery', 'connection', 'band'].includes(e.type)],
];
const PAGE_SIZE = 10;

export function download(rows, startT, file = 'chakraview-incidents.csv') {
  const head = ['time', 'shift_time', 'severity', 'type', 'description', 'vehicle', 'worker'];
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = rows.map((e) => [clock(e.at), startT != null ? mmss(e.t - startT) : '', levelLabel[e.level], typeLabel[e.type] ?? e.type, e.text, e.vehicleId, e.workerId].map(cell).join(','));
  const url = URL.createObjectURL(new Blob([[head.join(','), ...lines].join('\n')], { type: 'text/csv' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: file });
  a.click();
  URL.revokeObjectURL(url);
}

export default function Incidents() {
  const { state } = useLiveData();
  const [type, setType] = useState('all');
  const [node, setNode] = useState('all');
  const [page, setPage] = useState(1);
  if (!state) return <Loading />;
  const { events, vehicles, workers, stats } = state;
  const match = TYPES.find(([key]) => key === type)[2];
  const of = events.filter((e) => node === 'all' || e.vehicleId === node || e.workerId === node);
  const rows = of.filter(match);
  const critical = events.filter((e) => e.level === 'danger').length;
  const current = Math.min(page, Math.max(1, Math.ceil(rows.length / PAGE_SIZE)));
  const filter = (set) => (value) => { set(value); setPage(1); };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Incidents</h1>
          <p className="muted">{events.length ? `${events.length} this shift · ${critical} critical` : 'Nothing has happened yet this shift'}</p>
        </div>
        <button onClick={() => download(rows, stats.startT)} disabled={!rows.length}>Export CSV</button>
      </div>

      <Card className="incident-card">
        <div className="filters">
          <div className="chips">
            {TYPES.map(([key, label, fn]) => (
              <button key={key} className={type === key ? 'chip active' : 'chip'} onClick={() => filter(setType)(key)}>
                {label}<em className="chip-count">{of.filter(fn).length}</em>
              </button>
            ))}
          </div>
          <select value={node} onChange={(e) => filter(setNode)(e.target.value)} aria-label="Vehicle or worker">
            <option value="all">All vehicles and workers</option>
            {[...vehicles, ...workers].map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
          </select>
        </div>

        {rows.length ? (
          <>
            <IncidentList events={rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)} />
            {rows.length > PAGE_SIZE && <Pager page={current} size={PAGE_SIZE} total={rows.length} onPage={setPage} />}
          </>
        ) : (
          <p className="empty">Nothing to show here</p>
        )}
      </Card>
    </div>
  );
}
