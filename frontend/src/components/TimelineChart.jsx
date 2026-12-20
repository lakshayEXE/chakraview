import { useEffect, useRef, useState } from 'react';
import { mmss } from '../lib/format';

const PAD = { top: 12, right: 12, bottom: 28, left: 32 };
const GAP = 2;
const MAX_BARS = 30;

function topRounded(x, y, w, h, r) {
  const rr = Math.min(r, h, w / 2);
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`;
}

function useSize() {
  const ref = useRef(null);
  const [size, setSize] = useState([0, 0]);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSize([Math.round(entry.contentRect.width), Math.floor(entry.contentRect.height)]));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, ...size];
}

export default function TimelineChart({ buckets, bucketSec, series, minSlots = 20, height: fixed = 240, fill = false }) {
  const [ref, W, H] = useSize();
  const height = fill ? H : fixed;
  const [hover, setHover] = useState(null);

  const group = Math.ceil(Math.max(buckets.length, minSlots) / MAX_BARS);
  const size = bucketSec * group;
  const bins = [];
  buckets.forEach((b, i) => {
    const bin = (bins[Math.floor(i / group)] ??= Object.fromEntries(series.map((s) => [s.key, 0])));
    series.forEach((s) => { bin[s.key] += b[s.key]; });
  });
  const slots = Math.max(bins.length, Math.ceil(minSlots / group));
  const totals = bins.map((b) => series.reduce((sum, s) => sum + b[s.key], 0));
  const plotH = Math.max(1, height - PAD.top - PAD.bottom);
  const lines = plotH < 80 ? 2 : 4;
  const step = Math.ceil(Math.max(4, ...totals) / lines);
  const ticks = Array.from({ length: lines + 1 }, (_, i) => i * step);
  const max = step * lines;

  const plotW = Math.max(1, W - PAD.left - PAD.right);
  const slot = plotW / slots;
  const barW = Math.max(3, Math.min(28, slot * 0.62));
  const y = (v) => PAD.top + plotH - (v / max) * plotH;
  const labelEvery = Math.ceil(slots / 7);
  const sums = series.map((s) => bins.reduce((sum, b) => sum + b[s.key], 0));

  return (
    <div className={fill ? 'chart chart-fill' : 'chart'}>
      <div className="chart-legend">
        {series.map((s, i) => (
          <span key={s.key}>
            <i className={`swatch fill-${s.tone}`} />
            {s.label} <strong>{sums[i]}</strong>
          </span>
        ))}
        <span className="chart-note">Each bar = {size} s</span>
      </div>
      <div className="chart-plot" ref={ref} style={fill ? undefined : { height }}>
        {!buckets.length ? (
          <div className="spark-empty" style={{ height }}>Waiting for the shift to start</div>
        ) : W > 0 && height > 0 && (
          <svg width={W} height={height} role="img" aria-label={`Incidents per ${size} seconds this shift`}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.left} x2={PAD.left + plotW} y1={y(t)} y2={y(t)} className={t ? 'chart-grid' : 'chart-base'} />
                <text x={PAD.left - 8} y={y(t) + 3.5} className="chart-tick" textAnchor="end">{t}</text>
              </g>
            ))}
            {Array.from({ length: slots + 1 }, (_, i) => i).filter((i) => i % labelEvery === 0).map((i) => (
              <text key={i} x={PAD.left + i * slot} y={height - 8} className="chart-tick" textAnchor={i ? (i === slots ? 'end' : 'middle') : 'start'}>{mmss(i * size)}</text>
            ))}
            {bins.map((b, i) => {
              const x = PAD.left + i * slot + (slot - barW) / 2;
              const shown = series.filter((s) => b[s.key] > 0);
              let base = 0;
              return (
                <g key={i} className={hover === i ? 'chart-col active' : 'chart-col'} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                  <rect x={PAD.left + i * slot} y={PAD.top} width={slot} height={plotH} className="chart-hit" />
                  {shown.map((s, j) => {
                    const top = y(base + b[s.key]);
                    const bottom = y(base) - (j ? GAP : 0);
                    base += b[s.key];
                    const h = Math.max(bottom - top, 1);
                    return j === shown.length - 1
                      ? <path key={s.key} d={topRounded(x, bottom - h, barW, h, 4)} className={`fill-${s.tone}`} />
                      : <rect key={s.key} x={x} y={bottom - h} width={barW} height={h} className={`fill-${s.tone}`} />;
                  })}
                </g>
              );
            })}
          </svg>
        )}
        {hover != null && bins[hover] && (
          <div className={hover > slots / 2 ? 'chart-tip flip' : 'chart-tip'} style={{ left: PAD.left + (hover + 0.5) * slot }}>
            <strong>{mmss(hover * size)} – {mmss((hover + 1) * size)}</strong>
            {totals[hover] ? series.map((s) => (
              <span key={s.key}>
                <i className={`swatch fill-${s.tone}`} />
                {s.label}: {bins[hover][s.key]}
              </span>
            )) : <span className="muted">No incidents</span>}
          </div>
        )}
      </div>
    </div>
  );
}
