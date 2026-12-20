import { Link } from 'react-router-dom';
import Icon from './Icon';
import { seconds } from '../lib/format';

const names = (list) => list.map((n) => n.name).join(', ');
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const page = (list, base) => (list.length === 1 ? `${base}/${list[0].id}` : base);

function statusNow({ vehicles, workers, settings, feed, stats }, online) {
  if (!online || !settings.cloudConnected) return { tone: 'danger', icon: 'alert', title: 'No live connection', sub: 'The numbers below may be out of date', to: '/equipment' };

  const still = workers.filter((w) => w.sos);
  if (still.length) return { tone: 'danger', icon: 'alert', title: still.length === 1 ? `${still[0].name} needs help` : `${still.length} workers need help`, sub: 'Not moving after a fall', to: page(still, '/workers') };
  const down = workers.filter((w) => w.activity === 'fall');
  if (down.length) return { tone: 'danger', icon: 'alert', title: down.length === 1 ? `${down[0].name} has fallen` : `${down.length} workers down`, sub: 'Watching for movement', to: page(down, '/workers') };

  const driving = vehicles.filter((v) => v.online);
  const present = workers.filter((w) => w.online);
  if (!driving.length && !present.length) {
    return feed.endedAt && !feed.active
      ? { tone: 'idle', icon: 'history', title: 'Shift ended', sub: `Ran for ${seconds(stats.elapsed)}`, to: '/report' }
      : { tone: 'idle', icon: 'history', title: 'Waiting for the shift', sub: 'Starts with the first vehicle or band' };
  }

  const lost = vehicles.filter((v) => v.lastSeen && !v.online && (feed.active || v.source === 'hardware'));
  if (lost.length) return { tone: 'warning', icon: 'vehicle', title: lost.length === 1 ? `${lost[0].name} lost connection` : `${lost.length} vehicles lost connection`, sub: 'Stopped by the fail-safe', to: page(lost, '/vehicles') };
  for (const [command, word] of [['STOP', 'stopped'], ['SLOW', 'slowed']]) {
    const list = driving.filter((v) => v.command === command);
    if (list.length) return { tone: 'warning', icon: 'vehicle', title: list.length === 1 ? `${list[0].name} ${word}` : `${list.length} vehicles ${word}`, sub: list.length === 1 ? list[0].reason : names(list), to: page(list, '/vehicles') };
  }
  return { tone: 'safe', icon: 'check', title: 'All clear', sub: `${count(driving.length, 'vehicle')} running · ${count(present.length, 'worker')} on shift` };
}

export default function StatusNow({ state, online }) {
  const { tone, icon, title, sub, to } = statusNow(state, online);
  const Box = to ? Link : 'div';
  return (
    <Box className={`now now-${tone}`} {...(to && { to })} role="status">
      <span className="now-icon"><Icon name={icon} size={20} /></span>
      <span className="now-text">
        <strong>{title}</strong>
        <span>{sub}</span>
      </span>
      {to && <Icon name="arrow" size={16} className="now-go" />}
    </Box>
  );
}
