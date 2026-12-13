import { fmt, shortName } from '../lib/format';

export default function ZoneBar({ vehicle, settings }) {
  const { bluetoothRange, maxUltrasonic } = settings;
  const max = bluetoothRange * 1.15;
  const pos = (d) => `${(Math.min(Math.max(d, 0), max) / max) * 100}%`;
  const width = (d) => (Math.min(d, bluetoothRange) / max) * 100;
  const near = vehicle.pairs.filter((p) => p.zone !== 'clear');
  const sensing = vehicle.ultrasonic != null && vehicle.ultrasonic < maxUltrasonic;
  const ticks = Array.from({ length: Math.floor(max) + 1 }, (_, i) => i);

  return (
    <div className="zonebar">
      <div className="zonebar-track">
        <div className="zonebar-zones">
          <div className="zone zone-red" style={{ width: `${width(vehicle.envelope)}%` }} />
          <div className="zone zone-yellow" style={{ width: `${width(vehicle.warning) - width(vehicle.envelope)}%` }} />
          <div className="zone zone-blue" style={{ width: `${width(bluetoothRange) - width(vehicle.warning)}%` }} />
          <div className="zone zone-out" />
        </div>
        {sensing && <div className="zonebar-sensor" style={{ left: pos(vehicle.ultrasonic) }} />}
        {near.map((p) => (
          <div key={p.workerId} className={`zonebar-worker zone-${p.zone}`} style={{ left: pos(p.distance) }}>
            <span>{shortName(p.workerName)}</span>
          </div>
        ))}
      </div>
      <div className="zonebar-scale">
        {ticks.map((t) => (
          <span key={t} style={{ left: pos(t) }}>{t} m</span>
        ))}
      </div>
      <div className="zonebar-legend">
        <span><i className="swatch swatch-stop" />Stop zone {fmt(vehicle.envelope)} m</span>
        <span><i className="swatch swatch-warning" />Warning zone {fmt(vehicle.warning)} m</span>
        <span><i className="swatch swatch-bluetooth" />Detection range {fmt(bluetoothRange, 0)} m</span>
        <span><i className="swatch swatch-sensor" />Path ahead {sensing ? `blocked at ${fmt(vehicle.ultrasonic)} m` : 'clear'}</span>
      </div>
      <p className="muted small zonebar-note">Both zones grow with the vehicle's speed.</p>
    </div>
  );
}
