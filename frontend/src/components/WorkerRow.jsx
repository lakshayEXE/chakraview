import { Link } from 'react-router-dom';
import Badge from './Badge';
import Meter from './Meter';
import Vibration from './Vibration';
import { activityLabel, activityTone } from '../lib/format';

export default function WorkerRow({ worker }) {
  return (
    <Link to={`/workers/${worker.id}`} className="worker-row">
      <span className={`dot ${worker.online ? 'on' : ''}`} />
      <span className="worker-name">
        {worker.name}
        {worker.source === 'hardware' && <span className="tag">Hardware</span>}
      </span>
      <Vibration level={worker.alert} compact />
      {worker.sos ? <Badge tone="danger">Not moving</Badge> : <Badge tone={activityTone[worker.activity]}>{activityLabel[worker.activity]}</Badge>}
      <Meter value={worker.battery} low={worker.lowBattery} />
    </Link>
  );
}
