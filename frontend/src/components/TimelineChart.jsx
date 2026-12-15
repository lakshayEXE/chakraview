import { useState } from 'react';
import { mmss } from '../lib/format';

const PAD = { top: 12, right: 8, bottom: 22, left: 28 };
const GAP = 2;

function topRounded(x, y, w, h, r) {
  const rr = Math.min(r, h, w / 2);
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`;
}

export default function TimelineChart({ buckets, bucketSec, series, width: WIDTH = 1240, height: HEIGHT = 220 }) {
  const [hover, setHover] = useState(null);
  if (!buckets.length) return <div className="spark-empty" style={{ height: HEIGHT }}>Waiting for data</div>;

  const totals = buckets.map((b) => series.reduce((sum, s) => sum + b[s.key], 0));
  const max = Math.ceil(Math.max(2, ...totals) / 2) * 2;
  const plotW = WIDTH - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const slot = plotW / buckets.length;
  const barW = Math.max(2, Math.min(36, slot * 0.6));
  const y = (v) => PAD.top + plotH - (v / max) * plotH;
  const labelEvery = Math.ceil(buckets.length / 8);
  const ticks = [0, max / 2, max];

  return (
    <div className="chart">
      <div className="chart-legend">
        {series.map((s) => (
          <span key={s.key}>
            <i className={`swatch fill-${s.tone}`} />
            {s.label} {buckets.reduce((sum, b) => sum + b[s.key], 0)}
          </span>
        ))}
      </div>
      <div className="chart-plot">
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label="Incidents over the shift">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={WIDTH - PAD.right} y1={y(t)} y2={y(t)} className={t ? 'chart-grid' : 'chart-base'} />
              <text x={PAD.left - 6} y={y(t) + 3} className="chart-tick" textAnchor="end">{t}</text>
            </g>
          ))}
          {buckets.map((b, i) => {
            const x = PAD.left + i * slot + (slot - barW) / 2;
            const shown = series.filter((s) => b[s.key] > 0);
            let base = 0;
            return (
              <g key={i} className={hover === i ? 'chart-col active' : 'chart-col'} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                <rect x={PAD.left + i * slot} y={PAD.top} width={slot} height={plotH} className="chart-hit" />
                {shown.map((s, j) => {
                  const top = y(base + b[s.key]);
                  const bottom = y(base);
                  base += b[s.key];
                  const h = Math.max(bottom - top - (j ? GAP : 0), 1);
                  const yTop = bottom - (j ? GAP : 0) - h;
                  return j === shown.length - 1
                    ? <path key={s.key} d={topRounded(x, yTop, barW, h, 4)} className={`fill-${s.tone}`} />
                    : <rect key={s.key} x={x} y={yTop} width={barW} height={h} className={`fill-${s.tone}`} />;
                })}
                {i % labelEvery === 0 && <text x={x + barW / 2} y={HEIGHT - 6} className="chart-tick" textAnchor="middle">{mmss(i * bucketSec)}</text>}
              </g>
            );
          })}
        </svg>
        {hover != null && (
          <div className={hover > buckets.length / 2 ? 'chart-tip flip' : 'chart-tip'} style={{ left: `${((PAD.left + (hover + 0.5) * slot) / WIDTH) * 100}%` }}>
            <strong>{mmss(hover * bucketSec)}–{mmss((hover + 1) * bucketSec)}</strong>
            {series.map((s) => (
              <span key={s.key}>
                <i className={`swatch fill-${s.tone}`} />
                {s.label}: {buckets[hover][s.key]}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
