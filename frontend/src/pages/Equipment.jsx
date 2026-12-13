import { Link } from 'react-router-dom';
import { useLiveData } from '../context/LiveData';
import Badge from '../components/Badge';
import Card from '../components/Card';
import Loading from '../components/Loading';
import StatTile from '../components/StatTile';
import { ago, percent } from '../lib/format';

export default function Equipment() {
  const { state } = useLiveData();
  if (!state) return <Loading />;
  const { vehicles, workers, settings } = state;
  const devices = [...vehicles, ...workers];
  const online = devices.filter((d) => d.online).length;
  const check = devices.filter((d) => d.problems.length).length;
  const low = devices.filter((d) => d.lowBattery).length;
  const cloud = settings.mock ? 'Local test broker' : 'AWS IoT Core';

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Equipment</h1>
          <p className="muted">Vehicle units and worker bands</p>
        </div>
      </div>

      <div className="stats">
        <StatTile label="Cloud connection" value={settings.cloudConnected ? 'Connected' : 'Not connected'} tone={settings.cloudConnected ? 'success' : 'danger'} sub={cloud} />
        <StatTile label="Devices online" value={`${online}/${devices.length}`} tone={online < devices.length && state.feed.active ? 'warning' : undefined} sub="4 vehicles, 4 bands" />
        <StatTile label="Need a check" value={check} tone={check ? 'warning' : undefined} sub="Sensor not working" />
        <StatTile label="Low battery" value={low} tone={low ? 'warning' : undefined} sub="Charge or replace" />
        <StatTile label="Fall detection" value={settings.fallModel.connected ? 'Active' : 'Backup mode'} tone={settings.fallModel.connected ? 'success' : 'warning'} sub="Worker bands" />
      </div>

      <Card title="Devices">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Device</th>
                <th>Type</th>
                <th>Status</th>
                <th className="num">Battery</th>
                <th>Health</th>
                <th className="num">Problems this shift</th>
                <th>Last seen</th>
              </tr>
            </thead>
            <tbody>
              {devices.map((d) => {
                const vehicle = d.id.startsWith('vehicle');
                return (
                  <tr key={d.id}>
                    <td>
                      <Link to={`/${vehicle ? 'vehicles' : 'workers'}/${d.id}`}>{d.name}</Link>
                      {d.source === 'hardware' && <span className="tag">Hardware</span>}
                    </td>
                    <td>{vehicle ? 'Vehicle unit' : 'Worker band'}</td>
                    <td><Badge tone={d.online ? 'success' : d.lastSeen ? 'danger' : 'neutral'}>{d.online ? 'Online' : d.lastSeen ? 'Offline' : 'Waiting'}</Badge></td>
                    <td className={`num ${d.lowBattery ? 'text-danger' : ''}`}>{percent(d.battery)}</td>
                    <td>{d.problems.length ? <Badge tone="warning">Check: {d.problems.join(', ')}</Badge> : <span className="muted">OK</span>}</td>
                    <td className={`num ${d.faultCount ? 'text-warning' : ''}`}>{d.faultCount}</td>
                    <td className="muted">{d.lastSeen ? ago(d.lastSeen) : 'Never'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
