import InteractionCard from './InteractionCard';

export default function InteractionList({ active = [], history = [], empty = 'No interactions yet' }) {
  if (!active.length && !history.length) return <p className="empty">{empty}</p>;
  return (
    <div className="stack">
      {active.map((item) => (
        <InteractionCard key={item.id} item={item} />
      ))}
      {history.map((item) => (
        <InteractionCard key={item.id} item={item} ended />
      ))}
    </div>
  );
}
