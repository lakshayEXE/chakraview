import { share } from '../lib/format';

export default function StateBar({ parts, legend = false }) {
  const total = parts.reduce((sum, p) => sum + p.value, 0);
  return (
    <div>
      <div className="statebar" title={parts.map((p) => `${p.label} ${share(p.value, total)}%`).join(' · ')}>
        {parts.map((p) => p.value > 0 && <span key={p.label} className={`fill-${p.tone}`} style={{ width: `${(p.value / total) * 100}%` }} />)}
      </div>
      {legend && (
        <div className="statebar-legend">
          {parts.map((p) => (
            <span key={p.label}>
              <i className={`swatch fill-${p.tone}`} />
              {p.label} {share(p.value, total)}%
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
