import { Link } from 'react-router-dom';
import { fmt, seconds, zoneLabel, zoneTone } from '../lib/format';

export default function InteractionCard({ item, ended = false }) {
  const zone = ended ? item.peak : item.zone;
  const tone = zoneTone[zone];
  const label = item.clearSince != null ? 'Moving away' : zoneLabel[item.zone];
  const status = ended ? `Ended · ${seconds(item.duration)}` : `${label} · ${seconds(item.duration)}`;
  let detail;
  if (ended) detail = `Closest ${fmt(item.minDistance)} m · ${item.steps.map((s) => zoneLabel[s]).join(' → ')}`;
  else if (item.los) detail = `In front of the vehicle · ${fmt(item.distance)} m`;
  else detail = `Beside or behind · about ${fmt(item.estimate)} m`;

  return (
    <div className={`interaction tone-${tone}`}>
      <div className="interaction-head">
        <span className="interaction-title">
          <Link to={`/vehicles/${item.vehicleId}`}>{item.vehicleName}</Link>
          <span className="muted"> ↔ </span>
          <Link to={`/workers/${item.workerId}`}>{item.workerName}</Link>
        </span>
        <span className={`interaction-status text-${tone}`}>{status}</span>
      </div>
      <p className="interaction-detail">{detail}</p>
    </div>
  );
}
