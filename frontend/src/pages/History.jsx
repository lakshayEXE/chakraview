import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLiveData } from '../context/LiveData';
import Badge from '../components/Badge';
import Card from '../components/Card';
import Loading from '../components/Loading';
import Pager from '../components/Pager';
import StatTile from '../components/StatTile';
import { useApi } from '../lib/api';
import { dateTime, scoreTone, seconds } from '../lib/format';

export const dataLabel = (s) => (s.source === 'sender' ? `Simulated${s.pack ? ` · ${s.pack}` : ''}` : 'Live devices');
export const shiftPath = (id) => `/history/${encodeURIComponent(id)}`;

export function HistoryNotice() {
  const { state } = useLiveData();
  const history = state?.settings.history;
  if (!history?.enabled || history.ok) return null;
  return <p className="notice notice-danger">History is not being saved right now. Vehicles and bands are not affected.</p>;
}

export default function History() {
  const { state } = useLiveData();
  const { data, error } = useApi('/shifts', 10000);
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  if (!state || (!data && !error)) return <Loading />;

  const shifts = data ?? [];
  const sum = (key) => shifts.reduce((total, s) => total + (s.summary?.[key] ?? 0), 0);
  const average = shifts.length ? Math.round(sum('score') / shifts.length) : null;
  const current = Math.min(page, Math.max(1, Math.ceil(shifts.length / size)));
  const shown = shifts.slice((current - 1) * size, current * size);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Shift history</h1>
          <p className="muted">Every shift saved in the cloud, newest first</p>
        </div>
      </div>

      <HistoryNotice />

      <div className="stats">
        <StatTile label="Shifts recorded" value={shifts.length} />
        <StatTile label="Average safety score" value={average ?? '–'} tone={average == null ? undefined : scoreTone(average, state.settings.report)} sub="Out of 100" />
        <StatTile label="Near-misses" value={sum('nearMisses')} tone={sum('nearMisses') ? 'danger' : undefined} sub="All shifts" />
        <StatTile label="Falls" value={sum('falls')} tone={sum('falls') ? 'danger' : undefined} sub="All shifts" />
        <StatTile label="Slowdowns" value={sum('slowdowns')} sub="All shifts" />
      </div>

      <Card>
        {error ? (
          <p className="empty">{error}</p>
        ) : shifts.length ? (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Started</th>
                    <th>Length</th>
                    <th>Data</th>
                    <th className="num">Safety score</th>
                    <th className="num">Near-misses</th>
                    <th className="num">Slowdowns</th>
                    <th className="num">Falls</th>
                    <th className="num">Vibration alerts</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((s) => {
                    const tone = scoreTone(s.summary.score, state.settings.report);
                    return (
                      <tr key={s.shiftId} className="row-link" onClick={() => navigate(shiftPath(s.shiftId))}>
                        <td><Link to={shiftPath(s.shiftId)}>{dateTime(s.startedAt)}</Link></td>
                        <td className="muted">{seconds(s.elapsed)}</td>
                        <td className="muted">{dataLabel(s)}</td>
                        <td className="num"><Badge tone={tone}>{s.summary.score}</Badge></td>
                        <td className={`num ${s.summary.nearMisses ? 'text-danger' : ''}`}>{s.summary.nearMisses}</td>
                        <td className="num">{s.summary.slowdowns}</td>
                        <td className={`num ${s.summary.falls ? 'text-danger' : ''}`}>{s.summary.falls}</td>
                        <td className="num">{s.summary.bandAlerts}</td>
                        <td className="num">{s.current && !s.endedAt && <Badge tone="accent">In progress</Badge>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pager page={current} size={size} total={shifts.length} onPage={setPage} onSize={(n) => { setSize(n); setPage(1); }} />
          </>
        ) : (
          <p className="empty">No shifts saved yet. A shift is saved as soon as data starts arriving.</p>
        )}
      </Card>
    </div>
  );
}
