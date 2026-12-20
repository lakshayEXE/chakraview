import { Link } from 'react-router-dom';
import { useLiveData } from '../context/LiveData';
import Badge from '../components/Badge';
import Card from '../components/Card';
import EventList from '../components/EventList';
import Icon from '../components/Icon';
import Loading from '../components/Loading';
import Meter from '../components/Meter';
import NeedsAction, { actionItems } from '../components/NeedsAction';
import StatusNow from '../components/StatusNow';
import StatTile from '../components/StatTile';
import TimelineChart from '../components/TimelineChart';
import { SERIES } from './Report';
import { activityLabel, activityTone, clock, commandLabel, commandTone, fmt, scoreLabel, scoreTone, seconds, timeLost } from '../lib/format';

export default function Dashboard() {
  const { state, online } = useLiveData();
  if (!state) return <Loading />;
  const { vehicles, workers, events, stats, settings, feed } = state;
  const actions = actionItems(state);
  const tone = scoreTone(stats.score, settings.report);
  const lost = vehicles.reduce((sum, v) => sum + timeLost(v), 0);

  return (
    <div className="page fit">
      <div className="page-head">
        <div>
          <h1>Dashboard</h1>
          <p className="muted">
            {feed.startedAt
              ? `Shift started ${clock(feed.startedAt)} · ${feed.active ? `running for ${seconds(stats.elapsed)}` : `ended ${clock(feed.endedAt)}`}`
              : new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}
          </p>
        </div>
        <div className="head-actions">
          <Link to="/report" className="button">Shift report</Link>
          <Link to="/overview" className="button primary">Live floor <Icon name="arrow" size={14} /></Link>
        </div>
      </div>

      <div className="now-row">
        <StatusNow state={state} online={online} />
        <div className="stats">
          <StatTile label="Safety score" value={stats.score} tone={tone} sub={`${scoreLabel[tone]} · out of 100`} />
          <StatTile label="Near-misses" value={stats.nearMisses} tone={stats.nearMisses ? 'danger' : undefined} sub="Stopped in time" />
          <StatTile label="Falls" value={stats.falls} tone={stats.falls ? 'danger' : undefined} sub={stats.sos ? `${stats.sos} not moving` : 'Detected by bands'} />
          <StatTile label="Slowdowns" value={stats.slowdowns} sub="Worker close by" />
          <StatTile label="Time lost" value={seconds(lost)} sub="Stopped or slowed" />
        </div>
      </div>

      <div className="fit-grid">
        <Card title="Incidents over the shift" className="fit-chart">
          <TimelineChart buckets={stats.timeline} bucketSec={settings.report.bucketSec} series={SERIES} fill />
        </Card>

        <Card title="Needs action" className="fit-action" action={<span className="count">{actions.length}</span>}>
          <NeedsAction items={actions} fit />
        </Card>

        <Card title="Fleet" className="fit-fleet" action={<Link to="/vehicles" className="card-link">View all</Link>}>
          <div className="fit-rows">
            <ul className="rows">
              {vehicles.map((v) => (
                <li key={v.id}>
                  <Link to={`/vehicles/${v.id}`} className="row-main">
                    <strong>{v.name}{v.source === 'hardware' && <span className="tag">Hardware</span>}</strong>
                    <span className="muted small">{v.online ? v.reason : 'No live data'}</span>
                  </Link>
                  <Meter value={v.battery} low={v.lowBattery} />
                  <Badge tone={v.online ? commandTone[v.command] : 'neutral'}>{v.online ? commandLabel[v.command] : 'Offline'}</Badge>
                </li>
              ))}
            </ul>
          </div>
        </Card>

        <Card title="Workforce" className="fit-workers" action={<Link to="/workers" className="card-link">View all</Link>}>
          <div className="fit-rows">
            <ul className="rows">
              {workers.map((w) => (
                <li key={w.id}>
                  <Link to={`/workers/${w.id}`} className="row-main">
                    <strong>{w.name}{w.source === 'hardware' && <span className="tag">Hardware</span>}</strong>
                    <span className={`small ${w.sos ? 'text-danger' : w.online && w.alert !== 'NONE' ? 'text-warning' : 'muted'}`}>
                      {!w.online ? 'Band offline' : w.sos ? 'Not moving, send help' : w.alert !== 'NONE' ? `Band vibrating · ${w.alertReason}` : 'No vehicle close'}
                    </span>
                  </Link>
                  <Meter value={w.battery} low={w.lowBattery} />
                  <Badge tone={activityTone[w.activity]}>{activityLabel[w.activity]}</Badge>
                </li>
              ))}
            </ul>
          </div>
        </Card>

        <Card title="Recent activity" className="fit-activity" action={<Link to="/incidents" className="card-link">All incidents</Link>}>
          <EventList events={events.slice(0, 20)} fit />
        </Card>
      </div>
    </div>
  );
}
