import { Link } from 'react-router-dom';
import { useLiveData } from '../context/LiveData';
import Card from '../components/Card';
import Loading from '../components/Loading';
import StatTile from '../components/StatTile';
import TimelineChart from '../components/TimelineChart';
import { clock, fmt, scoreLabel, scoreTone, seconds } from '../lib/format';
import { timeLost } from './Vehicles';

const SERIES = [
  { key: 'nearMisses', label: 'Near-misses', tone: 'danger' },
  { key: 'slowdowns', label: 'Slowdowns', tone: 'warning' },
  { key: 'falls', label: 'Falls', tone: 'worker' },
];

export default function Report() {
  const { state } = useLiveData();
  if (!state) return <Loading />;
  const { vehicles, workers, stats, feed, settings } = state;
  const { report } = settings;
  const tone = scoreTone(stats.score, report);
  const duration = feed.startedAt ? ((feed.endedAt ?? Date.now()) - feed.startedAt) / 1000 : null;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Shift report</h1>
          <p className="muted">
            {feed.startedAt
              ? `Started ${clock(feed.startedAt)} · ${feed.active ? 'in progress' : `ended ${clock(feed.endedAt)}`} · ${seconds(duration)}`
              : 'No shift data yet'}
          </p>
        </div>
        <button className="no-print" onClick={() => window.print()}>Print report</button>
      </div>

      <div className="stats">
        <StatTile label="Safety score" value={stats.score} tone={tone} sub={`${scoreLabel[tone]} · out of 100`} />
        <StatTile label="Near-misses" value={stats.nearMisses} tone={stats.nearMisses ? 'danger' : undefined} sub="Vehicle stopped for a worker" />
        <StatTile label="Slowdowns" value={stats.slowdowns} sub="Worker in warning zone" />
        <StatTile label="Falls" value={stats.falls} tone={stats.falls ? 'danger' : undefined} sub={`${stats.sos} not moving after the fall`} />
        <StatTile label="Vibration alerts" value={stats.bandAlerts} sub="Sent to workers' bands" />
        <StatTile label="Equipment problems" value={stats.faults} tone={stats.faults ? 'warning' : undefined} sub="Sensors not working" />
      </div>

      <Card title="Incidents over the shift" action={<span className="muted small">{report.bucketSec} s per bar</span>}>
        <TimelineChart buckets={stats.timeline} bucketSec={report.bucketSec} series={SERIES} />
      </Card>

      <div className="grid-2">
        <Card title="By vehicle">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Vehicle</th>
                  <th className="num">Near-misses</th>
                  <th className="num">Slowdowns</th>
                  <th className="num">Stopped</th>
                  <th className="num">Time lost</th>
                  <th className="num">Distance</th>
                </tr>
              </thead>
              <tbody>
                {vehicles.map((v) => (
                  <tr key={v.id}>
                    <td><Link to={`/vehicles/${v.id}`}>{v.name}</Link></td>
                    <td className={`num ${v.nearMisses ? 'text-danger' : ''}`}>{v.nearMisses}</td>
                    <td className="num">{v.slowdowns}</td>
                    <td className="num">{seconds(v.stateTime.STOP)}</td>
                    <td className="num">{seconds(timeLost(v))}</td>
                    <td className="num">{fmt(v.distance, 0)} m</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="By worker">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Worker</th>
                  <th className="num">Near-misses</th>
                  <th className="num">Danger zone</th>
                  <th className="num">Warning zone</th>
                  <th className="num">Vibration alerts</th>
                  <th className="num">Falls</th>
                </tr>
              </thead>
              <tbody>
                {workers.map((w) => (
                  <tr key={w.id}>
                    <td><Link to={`/workers/${w.id}`}>{w.name}</Link></td>
                    <td className={`num ${w.nearMisses ? 'text-danger' : ''}`}>{w.nearMisses}</td>
                    <td className="num">{seconds(w.exposure.danger)}</td>
                    <td className="num">{seconds(w.exposure.warning)}</td>
                    <td className="num">{w.alertsReceived}</td>
                    <td className={`num ${w.falls ? 'text-danger' : ''}`}>{w.falls}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

    </div>
  );
}
