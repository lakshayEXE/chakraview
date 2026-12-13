export default function Facts({ items }) {
  return (
    <ul className="list facts">
      {items.map(([label, value, tone]) => (
        <li key={label}>
          <span className="muted">{label}</span>
          <strong className={tone ? `text-${tone}` : undefined}>{value}</strong>
        </li>
      ))}
    </ul>
  );
}
