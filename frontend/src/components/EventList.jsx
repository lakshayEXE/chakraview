import { ago, levelTone } from '../lib/format';

export default function EventList({ events, empty = 'No events yet' }) {
  if (!events.length) return <p className="empty">{empty}</p>;
  return (
    <ul className="events">
      {events.map((e) => (
        <li key={e.id} className={`event tone-${levelTone[e.level]}`}>
          <span>{e.text}</span>
          <time>{ago(e.at)}</time>
        </li>
      ))}
    </ul>
  );
}
