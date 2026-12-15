import { useEffect, useRef, useState } from 'react';
import { mmss } from '../lib/format';

const SERIES = [
  { key: 'nearMisses', type: 'stop', label: 'Near-misses', one: 'Near-miss', tone: 'danger' },
  { key: 'slowdowns', type: 'slow', label: 'Slowdowns', one: 'Slowdown', tone: 'warning' },
  { key: 'falls', type: 'fall', label: 'Falls', one: 'Fall', tone: 'worker' },
];
const TONE = Object.fromEntries(SERIES.map((s) => [s.type, s]));
const PAD = { top: 14, right: 40, left: 84 };
const PLOT_H = 170;
const AXIS_H = 30;
const LANE_H = 26;
const STEPS = [10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];

function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

function at(points, s) {
  let i = points.findIndex(([t]) => t >= s);
  if (i <= 0) return points[i === 0 ? 0 : points.length - 1][1];
  const [[t0, v0], [t1, v1]] = [points[i - 1], points[i]];
  return t1 === t0 ? v1 : v0 + ((s - t0) / (t1 - t0)) * (v1 - v0);
}

export default function ShiftChart({ stats, events, vehicles, bucketSec, live }) {
  const [ref, W] = useWidth();
  const [focus, setFocus] = useState(null);
  const [hover, setHover] = useState(null);
  const [mark, setMark] = useState(null);
  const { timeline, startT, elapsed } = stats;

  const duration = Math.max(60, elapsed, timeline.length * bucketSec);
  const plotW = Math.max(1, W - PAD.left - PAD.right);
  const x = (s) => PAD.left + (Math.min(Math.max(s, 0), duration) / duration) * plotW;
  const lines = SERIES.map((s) => {
    let sum = 0;
    const points = [[0, 0]];
    timeline.forEach((b, i) => {
      sum += b[s.key];
      points.push([Math.min((i + 1) * bucketSec, Math.max(elapsed, i * bucketSec)), sum]);
    });
    if (elapsed > points[points.length - 1][0]) points.push([elapsed, sum]);
    const recent = timeline.slice(Math.max(0, Math.floor((elapsed - 60) / bucketSec) + 1)).reduce((n, b) => n + b[s.key], 0);
    return { ...s, points, total: sum, recent };
  });
  const top = Math.max(2, ...lines.map((l) => l.total));
  const yMax = Math.ceil(top / 2) * 2;
  const y = (v) => PAD.top + PLOT_H - (v / yMax) * PLOT_H;
  const step = STEPS.find((s) => duration / s <= 6) ?? 3600;
  const xTicks = Array.from({ length: Math.floor(duration / step) + 1 }, (_, i) => i * step);

  const lanes = [
    ...vehicles.map((v) => ({ id: v.id, label: v.name, match: (e) => e.vehicleId === v.id && (e.type === 'stop' || e.type === 'slow') })),
    { id: 'workers', label: 'Workers', match: (e) => e.type === 'fall' },
  ];
  const laneTop = PAD.top + PLOT_H + AXIS_H;
  const H = laneTop + lanes.length * LANE_H + 4;
  const marks = startT == null ? [] : events.filter((e) => TONE[e.type] && e.t >= startT);

  const ends = lines.map((l) => ({ key: l.key, value: l.total, y: y(l.total) })).sort((a, b) => b.y - a.y);
  ends.forEach((e, i) => { if (i && ends[i - 1].y - e.y < 13) e.y = ends[i - 1].y - 13; });
  const endY = Object.fromEntries(ends.map((e) => [e.key, e.y]));

  const onMove = (e) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    setHover(px < PAD.left - 4 || px > PAD.left + plotW + 4 ? null : Math.min(elapsed, ((px - PAD.left) / plotW) * duration));
  };
  const dim = (key) => (focus && focus !== key ? 'dim' : '');

  return (
    <div className="shift-chart">
      <div className="sc-tabs" role="list">
        {lines.map((l) => (
          <button key={l.key} role="listitem" className={`sc-tab ${focus === l.key ? 'active' : ''} ${dim(l.key)}`}
            onMouseEnter={() => setFocus(l.key)} onMouseLeave={() => setFocus(null)} onFocus={() => setFocus(l.key)} onBlur={() => setFocus(null)}>
            <span className="sc-tab-label"><i className={`swatch fill-${l.tone}`} />{l.label}</span>
            <span className="sc-tab-value">
              <strong key={l.total}>{l.total}</strong>
              <small className={l.recent ? `text-${l.tone === 'worker' ? 'danger' : l.tone}` : 'muted'}>{l.recent ? `+${l.recent} in the last minute` : 'None in the last minute'}</small>
            </span>
          </button>
        ))}
      </div>

      <div className="chart-plot" ref={ref}>
        {startT == null ? (
          <div className="spark-empty" style={{ height: H }}>Waiting for the shift to start</div>
        ) : W > 0 && (
          <svg width={W} height={H} onMouseMove={onMove} onMouseLeave={() => setHover(null)} role="img" aria-label="Running total of near-misses, slowdowns and falls this shift, with where each happened">
            <defs>
              {SERIES.map((s) => (
                <linearGradient key={s.tone} id={`sc-fill-${s.tone}`} x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0" className={`sc-stop-${s.tone}`} stopOpacity="0.16" />
                  <stop offset="1" className={`sc-stop-${s.tone}`} stopOpacity="0" />
                </linearGradient>
              ))}
            </defs>

            {[0, yMax / 2, yMax].map((t) => (
              <g key={t}>
                <line x1={PAD.left} x2={PAD.left + plotW} y1={y(t)} y2={y(t)} className={t ? 'chart-grid' : 'chart-base'} />
                <text x={PAD.left - 10} y={y(t) + 3.5} className="chart-tick" textAnchor="end">{t}</text>
              </g>
            ))}
            {xTicks.map((t) => (
              <g key={t}>
                <line x1={x(t)} x2={x(t)} y1={laneTop - 6} y2={H - 4} className="sc-vgrid" />
                <text x={x(t)} y={PAD.top + PLOT_H + 18} className="chart-tick" textAnchor={t === 0 ? 'start' : 'middle'}>{mmss(t)}</text>
              </g>
            ))}

            {lines.map((l) => (
              <g key={l.key} className={`sc-series ${dim(l.key)}`}>
                <path d={`M${l.points.map(([t, v]) => `${x(t)},${y(v)}`).join('L')}L${x(elapsed)},${y(0)}L${x(0)},${y(0)}Z`} fill={`url(#sc-fill-${l.tone})`} className="sc-area" />
                <path d={`M${l.points.map(([t, v]) => `${x(t)},${y(v)}`).join('L')}`} pathLength="1" className={`sc-line stroke-${l.tone}`} />
                <circle cx={x(elapsed)} cy={y(l.total)} r="3.5" className={`sc-end fill-${l.tone}`} />
                {live && <circle cx={x(elapsed)} cy={y(l.total)} r="3.5" className={`sc-pulse stroke-${l.tone}`} />}
                <text x={x(elapsed) + 9} y={endY[l.key] + 4} className="sc-end-label">{l.total}</text>
              </g>
            ))}

            {lanes.map((lane, i) => (
              <g key={lane.id} className="sc-lane">
                <line x1={0} x2={PAD.left + plotW} y1={laneTop + i * LANE_H} y2={laneTop + i * LANE_H} className="sc-lane-line" />
                <text x={0} y={laneTop + i * LANE_H + LANE_H / 2 + 4} className="sc-lane-label">{lane.label}</text>
                {marks.filter(lane.match).map((e) => (
                  <circle key={`${e.id}-${e.at}`} cx={x(e.t - startT)} cy={laneTop + i * LANE_H + LANE_H / 2} r={e.type === 'fall' ? 5 : 4}
                    className={`sc-mark fill-${TONE[e.type].tone} ${dim(TONE[e.type].key)}`}
                    onMouseEnter={() => setMark({ e, cx: x(e.t - startT), cy: laneTop + i * LANE_H })} onMouseLeave={() => setMark(null)} />
                ))}
              </g>
            ))}

            {hover != null && !mark && (
              <g className="sc-cross">
                <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={H - 4} />
                {lines.map((l) => <circle key={l.key} cx={x(hover)} cy={y(at(l.points, hover))} r="4" className={`fill-${l.tone}`} />)}
              </g>
            )}
          </svg>
        )}

        {mark ? (
          <div className={`chart-tip sc-tip ${mark.cx > W / 2 ? 'flip' : ''}`} style={{ left: mark.cx, top: mark.cy - 8 }}>
            <span className="muted">{mmss(mark.e.t - startT)} · {TONE[mark.e.type].one}</span>
            <strong>{mark.e.text}</strong>
          </div>
        ) : hover != null && (
          <div className={`chart-tip ${x(hover) > W / 2 ? 'flip' : ''}`} style={{ left: x(hover) }}>
            <strong>By {mmss(hover)}</strong>
            {lines.map((l) => (
              <span key={l.key}><i className={`swatch fill-${l.tone}`} />{l.label}: {Math.floor(at(l.points, hover))}</span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
