import { useLiveData } from '../context/LiveData';
import Loading from '../components/Loading';
import WorkerCard from '../components/WorkerCard';

export default function Workers() {
  const { state } = useLiveData();
  if (!state) return <Loading />;
  const { vehicles, workers } = state;
  const online = workers.filter((w) => w.online);
  const vibrating = online.filter((w) => w.alert !== 'NONE').length;
  const down = online.filter((w) => w.activity === 'fall').length;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Workers</h1>
          <p className="muted">
            {online.length ? `${online.length} of ${workers.length} online · ${vibrating} vibrating, ${down} fallen` : 'No band is online right now'}
          </p>
        </div>
      </div>

      <div className="unit-grid">
        {workers.map((w) => <WorkerCard key={w.id} worker={w} vehicles={vehicles} />)}
      </div>
    </div>
  );
}
