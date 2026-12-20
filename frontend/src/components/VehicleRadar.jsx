import { Link } from 'react-router-dom';
import Badge from './Badge';
import { commandLabel, commandTone, fmt, metres, percent, shortName } from '../lib/format';

const CX = 100;
const CY = 68;
const R = 56;
const ANGLES = { 'worker-1': 205, 'worker-2': 335, 'worker-3': 145, 'worker-4': 35 };

export function Radar({ vehicle, workers, compact = false }) {
  const scale = R / vehicle.range;
  const ring = (d) => Math.min(d * scale, R);
  const near = vehicle.pairs.filter((p) => p.zone !== 'clear');
  const vibrating = (id) => {
    const w = workers.find((x) => x.id === id);
    return w && w.alert !== 'NONE' && w.alertVehicleId === vehicle.id ? w.alert.toLowerCase() : null;
  };


  return (
    <svg viewBox={compact ? `${CX - R - 4} ${CY - R - 4} ${2 * R + 8} ${2 * R + 8}` : '0 0 200 142'} className="radar">
      <circle cx={CX} cy={CY} r={R} className="ring-bluetooth" />
      <circle cx={CX} cy={CY} r={ring(vehicle.warning)} className={`ring-warning ${vehicle.command === 'SLOW' ? 'active' : ''}`} />
      <circle cx={CX} cy={CY} r={ring(vehicle.envelope)} className={`ring-stop ${vehicle.command === 'STOP' ? 'active' : ''}`} />
      {near.map((p) => {
        const angle = ((p.los ? 270 : ANGLES[p.workerId] ?? 0) * Math.PI) / 180;
        const r = p.distance == null ? R : Math.max(ring(p.distance), 17);
        return <line key={p.workerId} x1={CX} y1={CY} x2={CX + r * Math.cos(angle)} y2={CY + r * Math.sin(angle)} className="bluetooth-link" />;
      })}
      <rect x={CX - 7} y={CY - 9} width="14" height="18" rx="3" className="radar-vehicle" />
      <rect x={CX - 4} y={CY - 8} width="8" height="3" rx="1" className="radar-front" />
      {near.map((p) => {
        const angle = ((p.los ? 270 : ANGLES[p.workerId] ?? 0) * Math.PI) / 180;
        const r = p.distance == null ? R : Math.max(ring(p.distance), 17);
        const x = CX + r * Math.cos(angle);
        const y = CY + r * Math.sin(angle);
        const left = x < CX;
        const vibe = vibrating(p.workerId);
        return (
          <g key={p.workerId} className={`radar-worker zone-${p.zone} ${vibe ? `buzz-${vibe}` : ''}`}>
            {vibe && <circle cx={x} cy={y} r="5" className={`vibe-ring vibe-ring-${vibe}`} />}
            <circle cx={x} cy={y} r="5" />
            <text x={x + (left ? -8 : 8)} y={y - 6} textAnchor={left ? 'end' : 'start'}>
              {shortName(p.workerName)}{!compact && (p.distance == null ? ' nearby' : ` ${metres(p.distance, vehicle.range)}m`)}
            </text>
          </g>
        );
      })}
      {!compact && !near.length && (
        <text x={CX} y={CY + R + 13} textAnchor="middle" className="radar-empty">
          {vehicle.online ? 'No workers nearby' : vehicle.source === 'hardware' ? 'Waiting for hardware' : 'No data'}
        </text>
      )}
    </svg>
  );
}

export default function VehicleRadar({ vehicle, workers, link = true }) {
  const Box = link ? Link : 'div';
  const status = vehicle.online ? commandLabel[vehicle.command] : 'Offline';

  return (
    <Box to={link ? `/vehicles/${vehicle.id}` : undefined} className="card radar-card">
      <div className="card-head">
        <h3>
          {vehicle.name}
          {vehicle.source === 'hardware' && <span className="tag">Hardware</span>}
        </h3>
        <Badge tone={vehicle.online ? commandTone[vehicle.command] : 'neutral'}>{status}</Badge>
      </div>
      <Radar vehicle={vehicle} workers={workers} />
      <div className="radar-foot">
        <span>{fmt(vehicle.speed)} m/s</span>
        {vehicle.lowBattery && <span className="text-danger">Battery {percent(vehicle.battery)}</span>}
        <span>Stop {metres(vehicle.envelope, vehicle.range)} m · Warn {metres(vehicle.warning, vehicle.range)} m</span>
      </div>
      <p className="radar-reason">{vehicle.reason}</p>
    </Box>
  );
}
