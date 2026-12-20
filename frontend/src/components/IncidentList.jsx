import { Link } from 'react-router-dom';
import Badge from './Badge';
import { clock, levelTone, typeLabel } from '../lib/format';

const target = (e) => (e.vehicleId ? `/vehicles/${e.vehicleId}` : e.workerId ? `/workers/${e.workerId}` : null);

export default function IncidentList({ events }) {
  return (
    <ul className="incidents">
      {events.map((e) => {
        const to = target(e);
        const Row = to ? Link : 'div';
        return (
          <li key={`${e.id}-${e.at}`}>
            <Row to={to ?? undefined} className="incident">
              <span className="incident-text">{e.text}</span>
              <Badge tone={levelTone[e.level]}>{typeLabel[e.type] ?? e.type}</Badge>
              <time>{clock(e.at)}</time>
            </Row>
          </li>
        );
      })}
    </ul>
  );
}
