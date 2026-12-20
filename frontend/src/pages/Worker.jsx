import { Link, useParams } from 'react-router-dom';
import { useLiveData } from '../context/LiveData';
import Badge from '../components/Badge';
import Card from '../components/Card';
import EventList from '../components/EventList';
import Facts from '../components/Facts';
import InteractionList from '../components/InteractionList';
import Loading from '../components/Loading';
import StatTile from '../components/StatTile';
import StateBar from '../components/StateBar';
import Vibration from '../components/Vibration';
import FloorMap from '../components/FloorMap';
import { activityLabel, activityTone, ago, alertShort, alertTone, away, minutes, percent, seconds, zoneLabel, zoneTone } from '../lib/format';
import { activityParts } from './Workers';

export default function Worker() {
  const { id } = useParams();
  const { state } = useLiveData();
  if (!state) return <Loading />;
  const w = state.workers.find((x) => x.id === id);
  if (!w) return <p className="empty">Worker not found</p>;

  const mine = (i) => i.workerId === id;
  const active = state.interactions.active.filter(mine);
  const past = state.interactions.history.filter(mine).slice(0, 10);
  const alerts = state.events.filter(mine).slice(0, 10);
  const limit = state.settings.lowBattery.worker;

  return (
    <div className="page">
      <Link to="/workers" className="back">← Workers</Link>
      {w.sos && <div className="notice notice-danger">{w.name} has fallen and is not moving. Send help.</div>}
      <div className="page-head">
        <div>
          <h1>
            {w.name}
            {w.source === 'hardware' && <span className="tag">Hardware</span>}
          </h1>
          <p className="muted">{w.online ? `Band online · updated ${ago(w.lastSeen)}` : 'Band offline'}</p>
        </div>
        <div className="head-badges">
          <Vibration level={w.alert} />
          <Badge tone={activityTone[w.activity]}>{activityLabel[w.activity]}</Badge>
        </div>
      </div>

      <div className="stats">
        <StatTile label="Activity" value={activityLabel[w.activity]} tone={w.activity === 'fall' ? 'danger' : undefined} sub={w.sos ? 'Not moving, send help' : undefined} />
        <StatTile label="Band battery" value={percent(w.battery)} tone={w.lowBattery ? 'warning' : undefined} sub={w.lowBattery ? 'Low, replace or charge' : `${limit}% in ${minutes(w.batteryEtaMin)}`} />
        <StatTile label="Band" value={w.online ? 'Online' : 'Offline'} tone={w.online ? undefined : 'warning'} sub={w.problems.length ? `Check: ${w.problems.join(', ')}` : undefined} />
        <StatTile label="Vibration" value={alertShort[w.alert]} tone={w.alert === 'NONE' ? undefined : alertTone[w.alert]} sub={w.alertReason ?? 'No vehicle close'} />
        <StatTile label="Near-misses" value={w.nearMisses} tone={w.nearMisses ? 'danger' : undefined} sub="This shift" />
        <StatTile label="Time in danger zone" value={seconds(w.exposure.danger)} tone={w.exposure.danger ? 'danger' : undefined} sub="This shift" />
      </div>

      <div className="grid-2">
        <Card title="On the floor">
          <FloorMap floor={state.settings.floor} vehicles={state.vehicles} workers={state.workers} focus={w.id} compact />
        </Card>
        <div className="side">
          <Card title="Nearby vehicles">
            {w.pairs.length ? (
              <ul className="list">
                {w.pairs.map((p) => (
                  <li key={p.vehicleId}>
                    <Link to={`/vehicles/${p.vehicleId}`}>{p.vehicleName}</Link>
                    <span className="muted">{p.estimate == null && p.zone === 'clear' ? 'Out of range' : away(p)}</span>
                    <Badge tone={zoneTone[p.zone]}>{zoneLabel[p.zone]}</Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="empty">Waiting for data</p>
            )}
          </Card>
          <Card title="Shift summary">
            <StateBar parts={activityParts(w)} legend />
            <Facts
              items={[
                ['Time in warning zone', seconds(w.exposure.warning)],
                ['Vibration alerts received', w.alertsReceived],
                ['Falls', w.falls, w.falls ? 'danger' : undefined],
                ['Not moving after a fall', w.sosCount, w.sosCount ? 'danger' : undefined],
              ]}
            />
          </Card>
        </div>
      </div>

      <div className="grid-2">
        <Card title="Alerts">
          <EventList events={alerts} empty="No alerts for this worker" />
        </Card>
        <Card title="Interactions with vehicles">
          <InteractionList active={active} history={past} empty="No interactions with vehicles yet" />
        </Card>
      </div>
    </div>
  );
}
