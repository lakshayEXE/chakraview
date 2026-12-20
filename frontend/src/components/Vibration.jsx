import { alertLabel } from '../lib/format';

export default function Vibration({ level }) {
  if (!level || level === 'NONE') return null;
  return (
    <span className={`vibe vibe-${level.toLowerCase()}`}>
      <i className="vibe-dot" />
      {alertLabel[level]}
    </span>
  );
}
