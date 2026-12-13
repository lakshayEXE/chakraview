import { Link } from 'react-router-dom';
import Badge from './Badge';
import Vibration from './Vibration';
import { activityLabel, activityTone, percent } from '../lib/format';

export default function WorkerRow({ worker }) {
  const lowBattery = worker.battery != null && worker.battery < 20;
  return (
    <Link to={`/workers/${worker.id}`} className="worker-row">
      <span className={`dot ${worker.online ? 'on' : ''}`} />
      <span className="worker-name">
        {worker.name}
        {worker.source === 'hardware' && <span className="tag">Hardware</span>}
      </span>
      {worker.sos && <Badge tone="danger">Not moving</Badge>}
      <Vibration level={worker.alert} compact />
      <Badge tone={activityTone[worker.activity]}>{activityLabel[worker.activity]}</Badge>
      <span className={`battery ${lowBattery ? 'low' : ''}`}>{percent(worker.battery)}</span>
    </Link>
  );
}
