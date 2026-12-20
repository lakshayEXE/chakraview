import UnitCard from './UnitCard';
import { Radar } from './VehicleRadar';
import { commandLabel, commandTone, fmt, nearest, offlineNote, percent } from '../lib/format';

export default function VehicleCard({ vehicle: v, workers }) {
  const near = nearest(v.pairs);
  const faulty = v.problems.length > 0;

  return (
    <UnitCard
      to={`/vehicles/${v.id}`}
      unit={v}
      status={commandLabel[v.command]}
      tone={commandTone[v.command]}
      note={faulty ? `Check ${v.problems.join(', ')}` : v.online ? v.reason : offlineNote(v)}
      noteTone={faulty ? 'warning' : undefined}
      facts={[
        ['Speed', v.online ? `${fmt(v.speed)} m/s` : '–'],
        ['Battery', percent(v.battery), v.lowBattery ? 'danger' : undefined],
        ['Nearest worker', near ? `${fmt(near.los ? near.distance : near.estimate)} m` : '–'],
      ]}
    >
      <Radar vehicle={v} workers={workers} compact />
    </UnitCard>
  );
}
