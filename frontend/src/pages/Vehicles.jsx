import { Link } from 'react-router-dom';
import { useLiveData } from '../context/LiveData';
import Badge from '../components/Badge';
import Card from '../components/Card';
import Loading from '../components/Loading';
import StatTile from '../components/StatTile';
import StateBar from '../components/StateBar';
import { away, commandLabel, commandTone, fmt, minutes, nearest, percent, seconds } from '../lib/format';

export const stateParts = (v) => [
  { label: 'Running', value: v.stateTime.RUN, tone: 'success' },
  { label: 'Slowed', value: v.stateTime.SLOW, tone: 'warning' },
  { label: 'Stopped', value: v.stateTime.STOP, tone: 'danger' },
];

export const timeLost = (v) => v.stateTime.SLOW * 0.5 + v.stateTime.STOP;

export default function Vehicles() {
  const { state } = useLiveData();
  if (!state) return <Loading />;
  const { vehicles } = state;
  const count = (command) => vehicles.filter((v) => v.online && v.command === command).length;
  const offline = vehicles.filter((v) => !v.online).length;
  const lost = vehicles.reduce((sum, v) => sum + timeLost(v), 0);
  const distance = vehicles.reduce((sum, v) => sum + v.distance, 0);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Vehicles</h1>
          <p className="muted">Fleet status for this shift</p>
        </div>
      </div>

      <div className="stats">
        <StatTile label="Running" value={count('RUN')} sub="Full speed" />
        <StatTile label="Slowed" value={count('SLOW')} tone={count('SLOW') ? 'warning' : undefined} sub="50% speed" />
        <StatTile label="Stopped" value={count('STOP')} tone={count('STOP') ? 'danger' : undefined} sub="Worker or obstacle ahead" />
        <StatTile label="Offline" value={offline} tone={offline ? 'warning' : undefined} sub="No data" />
        <StatTile label="Distance driven" value={`${fmt(distance, 0)} m`} sub="All vehicles, estimated" />
        <StatTile label="Time lost to safety" value={seconds(lost)} sub="Stopped, plus half of slowed" />
      </div>

      <Card title="Fleet">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Vehicle</th>
                <th>Status</th>
                <th>Reason</th>
                <th className="num">Speed</th>
                <th className="num">Battery</th>
                <th>Nearest worker</th>
                <th className="num">Near-misses</th>
                <th className="num">Slowdowns</th>
                <th>Running / slowed / stopped</th>
                <th>Health</th>
              </tr>
            </thead>
            <tbody>
              {vehicles.map((v) => {
                const near = nearest(v.pairs);
                return (
                  <tr key={v.id}>
                    <td>
                      <Link to={`/vehicles/${v.id}`}>{v.name}</Link>
                      {v.source === 'hardware' && <span className="tag">Hardware</span>}
                    </td>
                    <td><Badge tone={v.online ? commandTone[v.command] : 'neutral'}>{v.online ? commandLabel[v.command] : 'Offline'}</Badge></td>
                    <td className="muted wrap">{v.online ? v.reason : 'No live data'}</td>
                    <td className="num">{fmt(v.speed)} m/s</td>
                    <td className={`num ${v.lowBattery ? 'text-danger' : ''}`}>
                      {percent(v.battery)}
                      {v.batteryEtaMin != null && <span className="cell-sub">10% in {minutes(v.batteryEtaMin)}</span>}
                    </td>
                    <td>{near ? <>{near.workerName}<span className="cell-sub">{away(near)}</span></> : <span className="muted">None in range</span>}</td>
                    <td className={`num ${v.nearMisses ? 'text-danger' : ''}`}>{v.nearMisses}</td>
                    <td className="num">{v.slowdowns}</td>
                    <td className="bar-cell"><StateBar parts={stateParts(v)} /></td>
                    <td>{v.problems.length ? <Badge tone="warning">Check: {v.problems.join(', ')}</Badge> : <span className="muted">OK</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="legend">
          <span><i className="swatch fill-success" />Running</span>
          <span><i className="swatch fill-warning" />Slowed</span>
          <span><i className="swatch fill-danger" />Stopped</span>
        </p>
      </Card>
    </div>
  );
}
