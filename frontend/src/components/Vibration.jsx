import { alertLabel } from '../lib/format';

export default function Vibration({ level, compact = false }) {
  if (!level || level === 'NONE') return null;
  return (
    <span className={`vibe vibe-${level.toLowerCase()}`} title={alertLabel[level]}>
      <i className="vibe-dot" />
      {compact ? 'Vibrating' : alertLabel[level]}
    </span>
  );
}
