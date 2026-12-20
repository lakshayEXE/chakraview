import UnitCard from './UnitCard';
import { activityLabel, activityTone, alertTone, fmt, nearest, offlineNote, percent } from '../lib/format';

const C = 60;
const R = 56;
const ANGLES = { 'vehicle-1': 25, 'vehicle-2': 155, 'vehicle-3': 325, 'vehicle-4': 215 };

function WorkerRadar({ worker, vehicles }) {
  const vibrating = worker.online && worker.alert !== 'NONE';
  const state = worker.activity === 'fall' ? 'zone-danger' : vibrating ? `zone-${alertTone[worker.alert]}` : '';

  return (
    <svg viewBox="0 0 120 120" className="radar">
      <circle cx={C} cy={C} r={R} className="ring-band" />
      {worker.pairs.filter((p) => p.zone !== 'clear').map((p) => {
        const range = vehicles.find((v) => v.id === p.vehicleId)?.range;
        const r = p.distance == null || !range ? R : Math.min(Math.max((p.distance / range) * R, 28), R);
        const angle = ((ANGLES[p.vehicleId] ?? 0) * Math.PI) / 180;
        const x = C + r * Math.cos(angle);
        const y = C + r * Math.sin(angle);
        return (
          <g key={p.vehicleId}>
            <line x1={C} y1={C} x2={x} y2={y} className="bluetooth-link" />
            <rect x={x - 6} y={y - 8} width="12" height="16" rx="2.5" className="radar-vehicle" />
            <rect x={x - 3.5} y={y - 6.5} width="7" height="2.5" rx="1" className="radar-front" />
          </g>
        );
      })}
      <g className={`radar-person ${state}`}>
        {vibrating && <circle cx={C} cy={C} r="14" className={`vibe-ring vibe-ring-${worker.alert.toLowerCase()}`} />}
        <circle cx={C} cy={C - 6} r="5" />
        <path d={`M${C - 9} ${C + 10}a9 9 0 0 1 18 0a1.5 1.5 0 0 1-1.5 1.5h-15a1.5 1.5 0 0 1-1.5-1.5z`} />
      </g>
    </svg>
  );
}

export default function WorkerCard({ worker: w, vehicles }) {
  const near = nearest(w.pairs);
  const fallen = w.activity === 'fall';
  const vibrating = w.online && w.alert !== 'NONE';
  const faulty = w.problems.length > 0;
  const [status, tone] = w.sos ? ['Not moving', 'danger'] : fallen ? ['Fallen', 'danger'] : vibrating ? ['Vibrating', alertTone[w.alert]] : [activityLabel[w.activity], activityTone[w.activity]];
  const [note, noteTone] = !w.online
    ? [offlineNote(w)]
    : w.sos || fallen
      ? ['Send help now', 'danger']
      : faulty
        ? [`Check ${w.problems.join(', ')}`, 'warning']
        : [vibrating ? w.alertReason : 'No vehicle close'];

  return (
    <UnitCard
      to={`/workers/${w.id}`}
      unit={w}
      status={status}
      tone={tone}
      note={note}
      noteTone={noteTone}
      facts={[
        ['Near-misses', w.nearMisses, w.nearMisses ? 'danger' : undefined],
        ['Band battery', percent(w.battery), w.lowBattery ? 'danger' : undefined],
        ['Nearest vehicle', near ? `${fmt(near.los ? near.distance : near.estimate)} m` : '–'],
      ]}
    >
      <WorkerRadar worker={w} vehicles={vehicles} />
    </UnitCard>
  );
}
