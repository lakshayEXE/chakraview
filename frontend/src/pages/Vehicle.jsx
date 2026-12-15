import { Link, useParams } from 'react-router-dom';
import { useLiveData } from '../context/LiveData';
import Badge from '../components/Badge';
import Card from '../components/Card';
import EventList from '../components/EventList';
import Facts from '../components/Facts';
import InteractionList from '../components/InteractionList';
import Loading from '../components/Loading';
import Sparkline from '../components/Sparkline';
import StatTile from '../components/StatTile';
import StateBar from '../components/StateBar';
import ZoneBar from '../components/ZoneBar';
import FloorMap from '../components/FloorMap';
import VehicleRadar from '../components/VehicleRadar';
import { commandLabel, commandTone, fmt, minutes, percent, seconds } from '../lib/format';
import { stateParts, timeLost } from './Vehicles';

export default function Vehicle() {
  const { id } = useParams();
  const { state } = useLiveData();
  if (!state) return <Loading />;
  const v = state.vehicles.find((x) => x.id === id);
  if (!v) return <p className="empty">Vehicle not found</p>;

  const mine = (i) => i.vehicleId === id;
  const active = state.interactions.active.filter(mine);
  const past = state.interactions.history.filter(mine).slice(0, 8);
  const alerts = state.events.filter(mine).slice(0, 10);
  const limit = state.settings.lowBattery.vehicle;

  return (
    <div className="page">
      <Link to="/vehicles" className="back">← Vehicles</Link>
      <div className="page-head">
        <div>
          <h1>
            {v.name}
            {v.source === 'hardware' && <span className="tag">Hardware</span>}
          </h1>
          <p className="muted">{v.online ? v.reason : 'No live data'}</p>
        </div>
        <Badge tone={v.online ? commandTone[v.command] : 'neutral'}>{v.online ? commandLabel[v.command] : 'Offline'}</Badge>
      </div>

      <div className="stats">
        <StatTile label="Speed" value={`${fmt(v.speed)} m/s`} sub={`Allowed: ${Math.round(v.speedLimit * 100)}%`} />
        <StatTile label="Battery" value={percent(v.battery)} tone={v.lowBattery ? 'danger' : undefined} sub={v.lowBattery ? 'Critical, send for charging' : `${limit}% in ${minutes(v.batteryEtaMin)}`} />
        <StatTile label="Near-misses" value={v.nearMisses} tone={v.nearMisses ? 'danger' : undefined} sub="This shift" />
        <StatTile label="Time stopped" value={seconds(v.stateTime.STOP)} sub="For workers or obstacles" />
        <StatTile label="Distance driven" value={`${fmt(v.distance, 0)} m`} sub="This shift" />
        <StatTile label="Health" value={v.problems.length ? 'Needs check' : 'OK'} tone={v.problems.length ? 'warning' : undefined} sub={v.problems.length ? v.problems.join(', ') : 'All sensors working'} />
      </div>

      <div className="grid-2">
        <VehicleRadar vehicle={v} workers={state.workers} bluetoothRange={state.settings.bluetoothRange} link={false} />
        <Card title="On the floor">
          <FloorMap floor={state.settings.floor} vehicles={state.vehicles} workers={state.workers} focus={v.id} compact />
        </Card>
      </div>

      <Card title="Safety zones">
        <ZoneBar vehicle={v} settings={state.settings} />
      </Card>

      <div className="grid-2">
        <Card title="Speed" action={<span className="muted">{fmt(v.speed)} m/s</span>}>
          <Sparkline data={v.history.speed} min={0} />
        </Card>
        <Card title="Shift summary">
          <StateBar parts={stateParts(v)} legend />
          <Facts
            items={[
              ['Time lost to safety', seconds(timeLost(v))],
              ['Slowdowns for workers', v.slowdowns],
              ['Equipment problems', v.faultCount, v.faultCount ? 'warning' : undefined],
            ]}
          />
        </Card>
      </div>

      <div className="grid-2">
        <Card title="Interactions with workers">
          <InteractionList active={active} history={past} />
        </Card>
        <Card title="Alerts">
          <EventList events={alerts} empty="No alerts for this vehicle" />
        </Card>
      </div>
    </div>
  );
}
