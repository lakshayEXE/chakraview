import { Link } from 'react-router-dom';
import Badge from './Badge';

export default function UnitCard({ to, unit, status, tone, note, noteTone, facts, children }) {
  return (
    <Link to={to} className={`card unit-card ${unit.online ? '' : 'is-offline'}`}>
      {children}
      <div className="unit-info">
        <div className="unit-top">
          <h3>{unit.name}{unit.source === 'hardware' && <span className="tag">Hardware</span>}</h3>
          <Badge tone={unit.online ? tone : 'neutral'}>{unit.online ? status : 'Offline'}</Badge>
        </div>
        <p className={noteTone ? `text-${noteTone}` : 'muted'}>{note}</p>
        <dl>
          {facts.map(([label, value, factTone]) => (
            <div key={label}><dt>{label}</dt><dd className={factTone ? `text-${factTone}` : undefined}>{value}</dd></div>
          ))}
        </dl>
      </div>
    </Link>
  );
}
