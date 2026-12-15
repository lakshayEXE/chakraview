import { useLiveData } from '../context/LiveData';
import Card from '../components/Card';
import InteractionList from '../components/InteractionList';
import Loading from '../components/Loading';
import FloorMap from '../components/FloorMap';
import WorkerRow from '../components/WorkerRow';

export default function Overview() {
  const { state } = useLiveData();
  if (!state) return <Loading />;
  const { vehicles, workers, interactions, settings } = state;
  const moving = vehicles.filter((v) => v.online && v.command !== 'STOP').length;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Overview</h1>
          <p className="muted">Live factory floor · {moving} of {vehicles.length} vehicles moving · {workers.filter((w) => w.online).length} workers on the floor</p>
        </div>
      </div>

      <div className="overview-grid">
        <Card className="map-card">
          <FloorMap floor={settings.floor} vehicles={vehicles} workers={workers} />
        </Card>

        <aside className="side">
          <Card title="Live interactions" action={<span className="count">{interactions.active.length}</span>}>
            <InteractionList active={interactions.active} empty="No vehicle and worker close to each other" />
          </Card>
          <Card title="Workers">
            <div className="stack-tight">
              {workers.map((w) => (
                <WorkerRow key={w.id} worker={w} />
              ))}
            </div>
          </Card>
        </aside>
      </div>
    </div>
  );
}
