import { useLiveData } from '../context/LiveData';
import Card from '../components/Card';
import InteractionList from '../components/InteractionList';
import Loading from '../components/Loading';
import FloorMap from '../components/FloorMap';

const GUIDE = [
  ['vehicle', 'Vehicle'],
  ['worker', 'Worker'],
  ['slow', 'Slow-down zone'],
  ['stop', 'Stop zone'],
];

export default function Overview() {
  const { state } = useLiveData();
  if (!state) return <Loading />;
  const { vehicles, workers, interactions, settings } = state;
  const moving = vehicles.filter((v) => v.online && v.command !== 'STOP').length;
  const missing = [...vehicles, ...workers].filter((unit) => !unit.pos).map((unit) => unit.name);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Overview</h1>
          <p className="muted">{moving} of {vehicles.length} vehicles moving · {workers.filter((w) => w.online).length} workers on the floor</p>
        </div>
      </div>

      <div className="overview-grid">
        <Card className="map-card">
          <FloorMap floor={settings.floor} vehicles={vehicles} workers={workers} />
        </Card>

        <aside className="side">
          <Card title="Close to each other" className="side-grow">
            <InteractionList active={interactions.active} empty="Everyone is at a safe distance" />
          </Card>
          <Card title="Map guide">
            <ul className="map-guide">
              {GUIDE.map(([kind, label]) => <li key={kind}><i className={`guide-${kind}`} />{label}</li>)}
            </ul>
            {missing.length > 0 && missing.length < vehicles.length + workers.length && <p className="map-missing">Not on the map: {missing.join(', ')}</p>}
          </Card>
        </aside>
      </div>
    </div>
  );
}
