import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import FloorPlan from './FloorPlan';
import { activityLabel, alertShort, fmt, percent, shortName, zoneLabel } from '../lib/format';

const S = 20;
const MIN_STOP = 23;
const MIN_GAP = 10;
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
      <span>Speed {fmt(v.speed)} m/s</span>
      <span>Battery {percent(v.battery)}</span>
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
        <FloorPlan floor={floor} labels={!compact} />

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
          const stopR = Math.max(v.envelope * S, MIN_STOP);
          const slowR = Math.max(v.warning * S, stopR + MIN_GAP);
          const near = v.pairs.some((p) => ZONE_RANK[p.zone] >= ZONE_RANK.warning);
          return (
            <g
              key={v.id}
              className={`map-vehicle map-vehicle-${status} ${dim(v.id, related(v.id)) ? 'dim' : ''} ${focus === v.id ? 'focus' : ''}`}
              style={{ transform: `translate(${v.pos.x * S}px, ${v.pos.y * S}px)` }}
              onClick={() => navigate(`/vehicles/${v.id}`)}
              {...hover('v', v.id)}
            >
              {v.online && <circle r={slowR} className={`map-warning ${near ? 'active' : ''}`} />}
              {v.online && <circle r={stopR} className={`map-stop ${status === 'stop' ? 'active' : ''}`} />}
              <g className="map-turn" style={{ transform: `rotate(${angle}deg)` }}>
                <rect x="-16" y="-11" width="32" height="22" rx="5" className="map-body" />
                <rect x="7" y="-7" width="4.5" height="14" rx="1.5" className="map-front" />
              </g>
              <circle r={0.9 * S} className="map-hit" />
              <text y={compact ? -22 : -19} className="map-label">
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
              {(status === 'warn' || status === 'danger' || status === 'fall') && <circle r="12" className="map-ripple" />}
              {w.posEstimated && <circle r="16" className="map-estimate" />}
              <circle r="11" className="map-dot" />
              {status === 'fall' ? (
                <text y="4.5" className="map-fall">!</text>
              ) : (
                <path d="M0-6a2.9 2.9 0 1 1 0 5.8a2.9 2.9 0 1 1 0-5.8zM-5 5.8a5 5 0 0 1 10 0z" className="map-person" />
              )}
              <circle r={0.9 * S} className="map-hit" />
              <text y={w.pos.y * S > H - 34 ? -17 : compact ? 29 : 25} className="map-label">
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
      {!compact && !placedV.length && !placedW.length && <p className="map-empty"><span>Waiting for the first vehicle or worker</span></p>}
    </div>
  );
}
