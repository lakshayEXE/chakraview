import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveData } from '../context/LiveData';
import Badge from '../components/Badge';
import Card from '../components/Card';
import Loading from '../components/Loading';
import Pager from '../components/Pager';
import StatTile from '../components/StatTile';
import { clock, levelLabel, levelTone, mmss, typeLabel } from '../lib/format';

const TYPES = [
  ['all', 'All', () => true],
  ['near', 'Near-misses', (e) => e.type === 'stop'],
  ['falls', 'Falls', (e) => ['fall', 'sos', 'recovered'].includes(e.type)],
  ['slow', 'Slowdowns', (e) => ['slow', 'obstacle', 'resume', 'accel'].includes(e.type)],
  ['faults', 'Equipment', (e) => e.type === 'fault'],
  ['power', 'Battery & connection', (e) => ['battery', 'vehicle-battery', 'connection', 'band'].includes(e.type)],
];
const LEVELS = [['all', 'Any severity'], ['danger', 'Critical'], ['warning', 'Warning'], ['info', 'Info']];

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
  const [level, setLevel] = useState('all');
  const [node, setNode] = useState('all');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  if (!state) return <Loading />;
  const { events, vehicles, workers, stats } = state;
  const names = Object.fromEntries([...vehicles, ...workers].map((n) => [n.id, n.name]));
  const match = TYPES.find(([key]) => key === type)[2];
  const rows = events.filter((e) => match(e) && (level === 'all' || e.level === level) && (node === 'all' || e.vehicleId === node || e.workerId === node));
  const count = (fn) => events.filter(fn).length;
  const current = Math.min(page, Math.max(1, Math.ceil(rows.length / size)));
  const shown = rows.slice((current - 1) * size, current * size);
  const filter = (set) => (value) => { set(value); setPage(1); };
  const filtered = type !== 'all' || level !== 'all' || node !== 'all';
  const clear = () => { setType('all'); setLevel('all'); setNode('all'); setPage(1); };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Incidents</h1>
          <p className="muted">Everything that happened during this shift</p>
        </div>
        <button onClick={() => download(rows, stats.startT)} disabled={!rows.length}>Export CSV</button>
      </div>

      <div className="stats">
        <StatTile label="Critical" value={count((e) => e.level === 'danger')} tone={count((e) => e.level === 'danger') ? 'danger' : undefined} sub="Near-misses and falls" />
        <StatTile label="Warning" value={count((e) => e.level === 'warning')} sub="Slowdowns, faults, battery" />
        <StatTile label="Near-misses" value={count((e) => e.type === 'stop')} />
        <StatTile label="Falls" value={count((e) => e.type === 'fall' || e.type === 'sos')} />
        <StatTile label="Equipment problems" value={count((e) => e.type === 'fault' && e.level === 'warning')} />
        <StatTile label="Showing" value={`${rows.length}/${events.length}`} sub="With the filters below" />
      </div>

      <Card>
        <div className="filters">
          <div className="chips">
            {TYPES.map(([key, label, fn]) => (
              <button key={key} className={type === key ? 'chip active' : 'chip'} onClick={() => filter(setType)(key)}>
                {label}<em className="chip-count">{count(fn)}</em>
              </button>
            ))}
          </div>
          <div className="chips">
            {filtered && <button className="chip" onClick={clear}>Clear filters</button>}
            <select value={level} onChange={(e) => filter(setLevel)(e.target.value)}>
              {LEVELS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            <select value={node} onChange={(e) => filter(setNode)(e.target.value)}>
              <option value="all">All vehicles and workers</option>
              {[...vehicles, ...workers].map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
            </select>
          </div>
        </div>

        {rows.length ? (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Shift time</th>
                    <th>Severity</th>
                    <th>Type</th>
                    <th>What happened</th>
                    <th>Vehicle</th>
                    <th>Worker</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((e) => (
                    <tr key={`${e.id}-${e.at}`} className={`row-${levelTone[e.level]}`}>
                      <td className="muted">{clock(e.at)}</td>
                      <td className="muted">{stats.startT != null ? mmss(e.t - stats.startT) : '–'}</td>
                      <td><Badge tone={levelTone[e.level]}>{levelLabel[e.level]}</Badge></td>
                      <td>{typeLabel[e.type] ?? e.type}</td>
                      <td className="wrap">{e.text}</td>
                      <td>{e.vehicleId ? <Link to={`/vehicles/${e.vehicleId}`}>{names[e.vehicleId]}</Link> : <span className="muted">–</span>}</td>
                      <td>{e.workerId ? <Link to={`/workers/${e.workerId}`}>{names[e.workerId]}</Link> : <span className="muted">–</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={current} size={size} total={rows.length} onPage={setPage} onSize={filter(setSize)} />
          </>
        ) : (
          <p className="empty">No incidents match these filters</p>
        )}
      </Card>
    </div>
  );
}
