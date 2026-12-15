import { percent } from '../lib/format';

export default function Meter({ value, low }) {
  return (
    <span className={`meter ${low ? 'low' : ''}`}>
      <span className="meter-track"><span style={{ width: `${Math.max(0, Math.min(100, value ?? 0))}%` }} /></span>
      <span className="meter-value">{percent(value)}</span>
    </span>
  );
}
