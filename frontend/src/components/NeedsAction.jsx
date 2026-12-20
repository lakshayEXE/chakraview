import { Link } from 'react-router-dom';
import FitList from './FitList';
import Icon from './Icon';
import { percent } from '../lib/format';

export function actionItems(state) {
  const { vehicles, workers, settings } = state;
  const faulty = [...vehicles, ...workers].filter((n) => n.problems.length);
  const link = (n) => `/${n.id.startsWith('vehicle') ? 'vehicles' : 'workers'}/${n.id}`;
  return [
    ...(settings.cloudConnected ? [] : [{ tone: 'danger', text: 'Not connected to the cloud, no live data', to: '/equipment' }]),
    ...workers.filter((w) => w.sos).map((w) => ({ tone: 'danger', text: `${w.name}: not moving after a fall, send help`, to: link(w) })),
    ...workers.filter((w) => w.activity === 'fall' && !w.sos).map((w) => ({ tone: 'danger', text: `${w.name}: fall detected, watching for movement`, to: link(w) })),
    ...vehicles.filter((v) => v.lastSeen && !v.online).map((v) => ({ tone: 'danger', text: `${v.name}: connection lost, fail-safe stop`, to: link(v) })),
    ...vehicles.filter((v) => v.online && v.heldFor).map((v) => ({ tone: 'danger', text: `${v.name}: kept stopped next to a fallen worker`, to: link(v) })),
    ...vehicles.filter((v) => v.online && v.lostBands?.length).map((v) => ({ tone: 'warning', text: `${v.name}: slowed, lost contact with a band nearby`, to: link(v) })),
    ...vehicles.filter((v) => v.lowBattery).map((v) => ({ tone: 'danger', text: `${v.name}: battery critical (${percent(v.battery)})`, to: link(v) })),
    ...workers.filter((w) => w.lastSeen && !w.online).map((w) => ({ tone: 'warning', text: `${w.name}: band offline`, to: link(w) })),
    ...workers.filter((w) => w.lowBattery).map((w) => ({ tone: 'warning', text: `${w.name}: band battery low (${percent(w.battery)})`, to: link(w) })),
    ...faulty.map((n) => ({ tone: 'warning', text: `${n.name}: ${n.problems.join(', ')} not working`, to: link(n) })),
    ...(settings.fallModel.connected ? [] : [{ tone: 'warning', text: 'Fall detection running in backup mode', to: '/equipment' }]),
  ];
}

export default function NeedsAction({ items, fit = false }) {
  if (!items.length) return <p className="empty all-good"><Icon name="check" size={14} />Nothing needs attention</p>;
  const List = fit ? FitList : 'ul';
  return (
    <List className="events" {...(fit && { paged: true })}>
      {items.map((item) => (
        <li key={item.text} className={`event tone-${item.tone}`}>
          <Link to={item.to}>{item.text}</Link>
          <span className="muted">View →</span>
        </li>
      ))}
    </List>
  );
}
