import { useLiveData } from '../context/LiveData';
import Loading from '../components/Loading';
import VehicleCard from '../components/VehicleCard';

export default function Vehicles() {
  const { state } = useLiveData();
  if (!state) return <Loading />;
  const { vehicles, workers } = state;
  const count = (command) => vehicles.filter((v) => v.online && v.command === command).length;
  const online = vehicles.filter((v) => v.online).length;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Vehicles</h1>
          <p className="muted">
            {online ? `${online} of ${vehicles.length} online · ${count('RUN')} running, ${count('SLOW')} slowed, ${count('STOP')} stopped` : 'No vehicle is online right now'}
          </p>
        </div>
      </div>

      <div className="unit-grid">
        {vehicles.map((v) => <VehicleCard key={v.id} vehicle={v} workers={workers} />)}
      </div>
    </div>
  );
}
