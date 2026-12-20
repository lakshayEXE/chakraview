import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { activityLabel, alertShort, fmt, percent, shortName, zoneLabel } from '../lib/format';

const S = 20;
const ZONE_RANK = { clear: 0, detected: 1, warning: 2, danger: 3 };

function useUnwrapped() {
  const last = useRef({});
  return (id, heading) => {
    const prev = last.current[id];
    if (prev == null) return (last.current[id] = heading);
    const delta = ((((heading - prev) % 360) + 540) % 360) - 180;
    return (last.current[id] = prev + delta);
  };
}

function vehicleStatus(v) {
  if (!v.online) return 'offline';
  return { STOP: 'stop', SLOW: 'slow' }[v.command] ?? 'run';
}

const COMMAND_TEXT = { RUN: 'Running', SLOW: 'Slowed down', STOP: 'Stopped' };

function VehicleTip({ v }) {
  const near = v.pairs.filter((p) => ZONE_RANK[p.zone] >= ZONE_RANK.warning);
  return (
    <>
      <strong>{v.name} · {v.online ? COMMAND_TEXT[v.command] : 'Offline'}</strong>
      {v.online && <span className="muted">{v.reason}</span>}
      {v.posEstimated && <span className="muted">Real vehicle · position estimated from its speed</span>}
      <span>Speed {fmt(v.speed)} m/s · allowed {Math.round(v.speedLimit * 100)}%</span>
      <span>Acceleration {fmt(v.ax)} m/s²</span>
      <span>Battery {percent(v.battery)}</span>
      <span>Stop zone {fmt(v.envelope)} m · slow-down zone {fmt(v.warning)} m</span>
      {near.map((p) => (
        <span key={p.workerId}>{p.workerName}: {zoneLabel[p.zone].toLowerCase()}, {fmt(p.los ? p.distance : p.estimate)} m</span>
      ))}
    </>
  );
}

function WorkerTip({ w }) {
  return (
    <>
      <strong>{w.name} · {w.online ? activityLabel[w.activity] : 'Band offline'}</strong>
      {w.sos && <span className="text-danger">Not moving after a fall, send help</span>}
      <span>Band {alertShort[w.alert].toLowerCase()}{w.alertReason ? ` · ${w.alertReason}` : ''}</span>
      <span>Band battery {percent(w.battery)}</span>
      {w.source === 'hardware' && <span className="muted">{w.posEstimated ? 'Real band · distance estimated from Bluetooth, direction approximate' : 'Real band · no vehicle nearby, shown at a fixed spot'}</span>}
    </>
  );
}

function workerStatus(w) {
  if (!w.online) return 'offline';
  if (w.activity === 'fall') return 'fall';
  return { DANGER: 'danger', WARN: 'warn' }[w.alert] ?? 'ok';
}

export default function FloorMap({ floor, vehicles, workers, focus, compact = false }) {
  const navigate = useNavigate();
  const unwrap = useUnwrapped();
  const [tip, setTip] = useState(null);
  const box = useRef(null);
  if (!floor) return <p className="empty">No floor plan configured</p>;

  const W = floor.width * S;
  const H = floor.height * S;
  const placedV = vehicles.filter((v) => v.pos);
  const placedW = workers.filter((w) => w.pos);
  const missing = vehicles.length + workers.length - placedV.length - placedW.length;
  const byWorker = Object.fromEntries(placedW.map((w) => [w.id, w]));
  const dim = (id, related) => focus && focus !== id && !related;

  const links = placedV.flatMap((v) =>
    v.pairs
      .filter((p) => ZONE_RANK[p.zone] >= ZONE_RANK.warning && byWorker[p.workerId])
      .map((p) => ({ v, w: byWorker[p.workerId], zone: p.zone })),
  );
  const related = (id) => links.some((l) => (l.v.id === focus && l.w.id === id) || (l.w.id === focus && l.v.id === id));

  const hover = (kind, id) => ({
    onMouseMove: (e) => {
      const r = box.current.getBoundingClientRect();
      setTip({ kind, id, x: e.clientX - r.left, y: e.clientY - r.top, flip: e.clientX - r.left > r.width * 0.6 });
    },
    onMouseLeave: () => setTip(null),
  });
  const tipVehicle = tip?.kind === 'v' && vehicles.find((v) => v.id === tip.id);
  const tipWorker = tip?.kind === 'w' && workers.find((w) => w.id === tip.id);

  return (
    <div className={`floormap ${compact ? 'floormap-compact' : ''}`} ref={box}>
      <svg viewBox={`0 0 ${W} ${H}`} className="floor">
        <rect x="0" y="0" width={W} height={H} className="floor-bg" />
        {floor.areas.map((a) => (
          <g key={a.name}>
            <rect x={a.rect[0] * S} y={a.rect[1] * S} width={a.rect[2] * S} height={a.rect[3] * S} className={`area area-${a.kind}`} />
            <text x={(a.rect[0] + a.rect[2] / 2) * S} y={(a.rect[1] + a.rect[3] / 2) * S + 4} className="area-label">
              {a.name}
            </text>
          </g>
        ))}
        {floor.racks.map((r) => (
          <g key={r.name}>
            <rect x={r.rect[0] * S} y={r.rect[1] * S} width={r.rect[2] * S} height={r.rect[3] * S} rx="2" className="rack" />
            <text x={(r.rect[0] + r.rect[2] / 2) * S} y={(r.rect[1] + r.rect[3] / 2) * S + 4} className="rack-label">
              {r.name}
            </text>
          </g>
        ))}
        {floor.aisles.map((a) => (
          <g key={a.name}>
            <line x1={7 * S} x2={33 * S} y1={a.y * S} y2={a.y * S} className="aisle-line" />
            <text x={33.6 * S} y={a.y * S + 4} className="aisle-label">
              {a.name}
            </text>
          </g>
        ))}

        {links.map(({ v, w, zone }) => (
          <line
            key={`${v.id}-${w.id}`}
            x1={v.pos.x * S}
            y1={v.pos.y * S}
            x2={w.pos.x * S}
            y2={w.pos.y * S}
            className={`map-link map-link-${zone} ${dim(v.id, related(v.id)) && dim(w.id, related(w.id)) ? 'dim' : ''}`}
          />
        ))}

        {placedV.map((v) => {
          const status = vehicleStatus(v);
          const angle = unwrap(v.id, v.pos.heading ?? 0);
          const near = v.pairs.some((p) => ZONE_RANK[p.zone] >= ZONE_RANK.warning);
          return (
            <g
              key={v.id}
              className={`map-vehicle map-vehicle-${status} ${dim(v.id, related(v.id)) ? 'dim' : ''} ${focus === v.id ? 'focus' : ''}`}
              style={{ transform: `translate(${v.pos.x * S}px, ${v.pos.y * S}px)` }}
              onClick={() => navigate(`/vehicles/${v.id}`)}
              {...hover('v', v.id)}
            >
              {v.online && v.warning > 0 && <circle r={v.warning * S} className={`map-warning ${near ? 'active' : ''}`} />}
              {v.online && v.envelope > 0 && <circle r={v.envelope * S} className={`map-stop ${status === 'stop' ? 'active' : ''}`} />}
              <g className="map-turn" style={{ transform: `rotate(${angle}deg)` }}>
                <rect x={-0.6 * S} y={-0.4 * S} width={1.2 * S} height={0.8 * S} rx="3" className="map-body" />
                <path d={`M${0.6 * S - 2} ${-0.25 * S} L${0.6 * S + 5} 0 L${0.6 * S - 2} ${0.25 * S} Z`} className="map-nose" />
              </g>
              <circle r={0.9 * S} className="map-hit" />
              <text y={-0.75 * S} className="map-label">
                {shortName(v.name)}
              </text>
            </g>
          );
        })}

        {placedW.map((w) => {
          const status = workerStatus(w);
          return (
            <g
              key={w.id}
              className={`map-worker map-worker-${status} ${w.posEstimated ? 'estimated' : ''} ${dim(w.id, related(w.id)) ? 'dim' : ''} ${focus === w.id ? 'focus' : ''}`}
              style={{ transform: `translate(${w.pos.x * S}px, ${w.pos.y * S}px)` }}
              onClick={() => navigate(`/workers/${w.id}`)}
              {...hover('w', w.id)}
            >
              {(status === 'warn' || status === 'danger' || status === 'fall') && <circle r={0.4 * S} className="map-ripple" />}
              {w.posEstimated && <circle r={0.75 * S} className="map-estimate" />}
              <circle r={0.4 * S} className="map-dot" />
              {status === 'fall' && (
                <text y="4" className="map-fall">
                  !
                </text>
              )}
              <circle r={0.9 * S} className="map-hit" />
              <text y={0.4 * S + 13} className="map-label">
                {shortName(w.name)}
              </text>
            </g>
          );
        })}
      </svg>
      {(tipVehicle || tipWorker) && (
        <div className={`chart-tip map-tip ${tip.flip ? 'flip' : ''}`} style={{ left: tip.x, top: tip.y }}>
          {tipVehicle ? <VehicleTip v={tipVehicle} /> : <WorkerTip w={tipWorker} />}
        </div>
      )}
      {!compact && (
        <p className="legend">
          <span><i className="swatch swatch-map-vehicle" />Vehicle (arrow = direction)</span>
          <span><i className="swatch swatch-warning" />Slow-down zone: slow + band vibrates</span>
          <span><i className="swatch swatch-stop" />Stop zone: minimum stopping distance</span>
          <span><i className="swatch swatch-worker" />Worker</span>
          <span><i className="swatch swatch-vibe" />Band vibrating</span>
          <span><i className="swatch swatch-fall" />Fallen</span>
          {workers.some((w) => w.posEstimated) && <span><i className="swatch swatch-estimate" />Real band, position estimated</span>}
          {vehicles.some((v) => v.posEstimated) && <span>Real vehicle: position estimated from its speed</span>}
          {missing > 0 && <span>{missing} not on the map yet (no position)</span>}
        </p>
      )}
    </div>
  );
}
