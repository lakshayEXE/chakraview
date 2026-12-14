import { Link } from 'react-router-dom';
import { useLiveData } from '../context/LiveData';
import Card from '../components/Card';
import EventList from '../components/EventList';
import InteractionList from '../components/InteractionList';
import NeedsAction, { actionItems } from '../components/NeedsAction';
import Loading from '../components/Loading';
import StatTile from '../components/StatTile';
import FloorMap from '../components/FloorMap';
import WorkerRow from '../components/WorkerRow';
import { scoreLabel, scoreTone } from '../lib/format';

export default function Home() {
  const { state } = useLiveData();
  if (!state) return <Loading />;
  const { vehicles, workers, interactions, events, stats, settings } = state;
  const hasData = vehicles.some((v) => v.lastSeen) || workers.some((w) => w.lastSeen);
  const sos = workers.filter((w) => w.sos);
  const actions = actionItems(state);
  const tone = scoreTone(stats.score, settings.report);

  return (
    <div className="page">
      {!hasData && (
        <div className="notice">
          No sensor data yet. Live data appears here as soon as the vehicles and worker bands start sending.
        </div>
      )}
      {sos.map((w) => (
        <Link key={w.id} to={`/workers/${w.id}`} className="notice notice-danger">
          {w.name} has fallen and is not moving. Send help.
        </Link>
      ))}

      <div className="stats">
        <StatTile label="Safety score" value={stats.score} tone={tone} sub={`${scoreLabel[tone]} · this shift`} />
        <StatTile label="Vehicles active" value={`${stats.vehiclesActive}/${stats.vehiclesTotal}`} />
        <StatTile label="Workers on shift" value={`${stats.workersOnShift}/${stats.workersTotal}`} />
        <StatTile label="Near-misses" value={stats.nearMisses} tone={stats.nearMisses ? 'danger' : undefined} sub="Vehicle stopped for a worker" />
        <StatTile label="Falls" value={stats.falls} tone={stats.falls ? 'danger' : undefined} sub={stats.sos ? `${stats.sos} not moving after the fall` : undefined} />
      </div>

      <div className="home-grid">
        <section>
          <div className="section-head">
            <h2>Factory floor</h2>
            <span className="muted small">Live positions · click a vehicle or worker for details</span>
          </div>
          <div className="card">
            <FloorMap floor={settings.floor} vehicles={vehicles} workers={workers} />
          </div>
        </section>

        <aside className="side">
          <Card title="Needs action" action={<span className="count">{actions.length}</span>}>
            <NeedsAction items={actions} />
          </Card>
          <Card title="Live interactions" action={<span className="count">{interactions.active.length}</span>}>
            <InteractionList active={interactions.active} empty="No vehicle–worker interactions right now" />
          </Card>
          <Card title="Workers">
            <div className="stack-tight">
              {workers.map((w) => (
                <WorkerRow key={w.id} worker={w} />
              ))}
            </div>
          </Card>
          <Card title="Recent events" action={<Link to="/incidents" className="muted small">All incidents →</Link>}>
            <EventList events={events.slice(0, 8)} />
          </Card>
        </aside>
      </div>
    </div>
  );
}
