import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useLiveData } from '../context/LiveData';
import Badge from '../components/Badge';
import Card from '../components/Card';
import IncidentList from '../components/IncidentList';
import InteractionList from '../components/InteractionList';
import Loading from '../components/Loading';
import Pager from '../components/Pager';
import StatTile from '../components/StatTile';
import TimelineChart from '../components/TimelineChart';
import { useApi } from '../lib/api';
import { clock, dateTime, scoreLabel, scoreTone, seconds } from '../lib/format';
import { dataLabel, HistoryNotice } from './History';
import { download } from './Incidents';
import { SERIES, VehicleTable, WorkerTable } from './Report';

function usePage(total, initial = 10) {
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(initial);
  const current = Math.min(page, Math.max(1, Math.ceil(total / size)));
  return { page: current, size, total, onPage: setPage, onSize: (n) => { setSize(n); setPage(1); }, slice: (rows) => rows.slice((current - 1) * size, current * size) };
}

export default function Shift() {
  const { id } = useParams();
  const { state } = useLiveData();
  const { data: shift, error } = useApi(`/shifts/${encodeURIComponent(id)}`, 10000);
  const incidents = usePage(shift?.events.length ?? 0, 25);
  const calls = usePage(shift?.interactions.length ?? 0);

  if (error) {
    return (
      <div className="page">
        <Link to="/history" className="back">← Shift history</Link>
        <p className="empty">{error}</p>
      </div>
    );
  }
  if (!state || !shift) return <Loading />;

  const { summary } = shift;
  const tone = scoreTone(summary.score, state.settings.report);
  const running = shift.current && !shift.endedAt;

  return (
    <div className="page">
      <Link to="/history" className="back">← Shift history</Link>
      <div className="page-head">
        <div>
          <h1>Shift {dateTime(shift.startedAt)} {running && <Badge tone="accent">In progress</Badge>}</h1>
          <p className="muted">
            {dataLabel(shift)} · {seconds(shift.elapsed)} · {shift.endedAt ? `ended ${clock(shift.endedAt)}` : `last saved ${clock(shift.savedAt)}`}
          </p>
        </div>
        <div className="chips no-print">
          <button onClick={() => download(shift.events, shift.startT, `chakraview-shift-${dateTime(shift.startedAt).replace(/\W+/g, '-')}.csv`)} disabled={!shift.events.length}>Export CSV</button>
          <button onClick={() => window.print()}>Print</button>
        </div>
      </div>

      <HistoryNotice />

      <div className="stats">
        <StatTile label="Safety score" value={summary.score} tone={tone} sub={`${scoreLabel[tone]} · out of 100`} />
        <StatTile label="Near-misses" value={summary.nearMisses} tone={summary.nearMisses ? 'danger' : undefined} sub="Stopped in time" />
        <StatTile label="Slowdowns" value={summary.slowdowns} sub="Worker in warning zone" />
        <StatTile label="Falls" value={summary.falls} tone={summary.falls ? 'danger' : undefined} sub={`${summary.sos} did not get up`} />
        <StatTile label="Vibration alerts" value={summary.bandAlerts} sub="Sent to workers' bands" />
        <StatTile label="Equipment problems" value={summary.faults} tone={summary.faults ? 'warning' : undefined} sub="Sensors not working" />
      </div>

      <Card title="Incidents over the shift">
        <TimelineChart buckets={shift.timeline} bucketSec={shift.bucketSec} series={SERIES} />
      </Card>

      <div className="grid-2">
        <VehicleTable vehicles={shift.vehicles} />
        <WorkerTable workers={shift.workers} />
      </div>

      <Card title="Incidents" className="incident-card">
        {shift.events.length ? (
          <>
            <IncidentList events={incidents.slice(shift.events)} />
            <Pager {...incidents} />
          </>
        ) : (
          <p className="empty">No incidents in this shift</p>
        )}
      </Card>

      <Card title="Close calls">
        <InteractionList history={calls.slice(shift.interactions)} empty="No worker came close to a vehicle" />
        {shift.interactions.length > 0 && <Pager {...calls} />}
      </Card>
    </div>
  );
}
