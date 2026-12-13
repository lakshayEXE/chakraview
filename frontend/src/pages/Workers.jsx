import { Link } from 'react-router-dom';
import { useLiveData } from '../context/LiveData';
import Badge from '../components/Badge';
import Card from '../components/Card';
import Loading from '../components/Loading';
import StatTile from '../components/StatTile';
import StateBar from '../components/StateBar';
import Vibration from '../components/Vibration';
import { activityLabel, activityTone, away, minutes, nearest, percent, seconds } from '../lib/format';

export const activityParts = (w) => [
  { label: 'Idle', value: w.activityTime.idle, tone: 'neutral' },
  { label: 'Walking', value: w.activityTime.walking, tone: 'accent' },
  { label: 'Running', value: w.activityTime.running, tone: 'warning' },
  { label: 'Fallen', value: w.activityTime.fall, tone: 'danger' },
];

export default function Workers() {
  const { state } = useLiveData();
  if (!state) return <Loading />;
  const { workers, stats, settings } = state;
  const vibrating = workers.filter((w) => w.online && w.alert !== 'NONE').length;
  const down = workers.filter((w) => w.activity === 'fall').length;
  const lowBattery = workers.filter((w) => w.lowBattery).length;
  const danger = workers.reduce((sum, w) => sum + w.exposure.danger, 0);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Workers</h1>
          <p className="muted">Workforce safety for this shift</p>
        </div>
      </div>

      <div className="stats">
        <StatTile label="On shift" value={`${stats.workersOnShift}/${stats.workersTotal}`} sub="Bands online" />
        <StatTile label="Vibrating now" value={vibrating} tone={vibrating ? 'warning' : undefined} sub="Vehicle close" />
        <StatTile label="Down now" value={down} tone={down ? 'danger' : undefined} sub="Fallen right now" />
        <StatTile label="Falls this shift" value={stats.falls} tone={stats.falls ? 'danger' : undefined} sub={`${stats.sos} not moving after the fall`} />
        <StatTile label="Time in danger zone" value={seconds(danger)} sub="All workers" />
        <StatTile label="Low band battery" value={lowBattery} tone={lowBattery ? 'warning' : undefined} sub={`Below ${settings.lowBattery.worker}%`} />
      </div>

      <Card title="Workforce">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Worker</th>
                <th>Band</th>
                <th>Activity</th>
                <th>Vibration</th>
                <th>Nearest vehicle</th>
                <th className="num">Danger zone</th>
                <th className="num">Warning zone</th>
                <th className="num">Near-misses</th>
                <th className="num">Vibration alerts</th>
                <th>Activity this shift</th>
                <th className="num">Battery</th>
              </tr>
            </thead>
            <tbody>
              {workers.map((w) => {
                const near = nearest(w.pairs);
                return (
                  <tr key={w.id}>
                    <td>
                      <Link to={`/workers/${w.id}`}>{w.name}</Link>
                      {w.source === 'hardware' && <span className="tag">Hardware</span>}
                    </td>
                    <td>
                      <span className="inline"><span className={`dot ${w.online ? 'on' : ''}`} />{w.online ? 'Online' : 'Offline'}</span>
                    </td>
                    <td>
                      <span className="inline">
                        {w.sos && <Badge tone="danger">Not moving</Badge>}
                        <Badge tone={activityTone[w.activity]}>{activityLabel[w.activity]}</Badge>
                      </span>
                    </td>
                    <td>{w.alert === 'NONE' ? <span className="muted">Off</span> : <Vibration level={w.alert} compact />}</td>
                    <td>{near ? <>{near.vehicleName}<span className="cell-sub">{away(near)}</span></> : <span className="muted">None in range</span>}</td>
                    <td className={`num ${w.exposure.danger ? 'text-danger' : ''}`}>{seconds(w.exposure.danger)}</td>
                    <td className="num">{seconds(w.exposure.warning)}</td>
                    <td className={`num ${w.nearMisses ? 'text-danger' : ''}`}>{w.nearMisses}</td>
                    <td className="num">{w.alertsReceived}</td>
                    <td className="bar-cell"><StateBar parts={activityParts(w)} /></td>
                    <td className={`num ${w.lowBattery ? 'text-danger' : ''}`}>
                      {percent(w.battery)}
                      {w.batteryEtaMin != null && <span className="cell-sub">{settings.lowBattery.worker}% in {minutes(w.batteryEtaMin)}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="legend">
          <span><i className="swatch fill-neutral" />Idle</span>
          <span><i className="swatch fill-accent" />Walking</span>
          <span><i className="swatch fill-warning" />Running</span>
          <span><i className="swatch fill-danger" />Fallen</span>
        </p>
      </Card>
    </div>
  );
}
