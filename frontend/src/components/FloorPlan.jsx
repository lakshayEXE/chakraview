import { memo } from 'react';

const S = 20;
const BAY = 2;
const DOORS = [5, 14, 23, 32];

function Rack({ rect: [x, y, w, d], name, seed, labels }) {
  const bays = Math.round(w / BAY);
  return (
    <g>
      <rect x={x * S} y={y * S} width={w * S} height={d * S} rx="3" className="rack" />
      {Array.from({ length: bays * 2 }, (_, i) => {
        const n = (i * 7 + seed * 5 + (i % 5) * 3) % 11;
        if (n === 4) return null;
        const bay = Math.floor(i / 2);
        const wide = n % 3 !== 0;
        return (
          <rect
            key={i}
            x={(x + bay * BAY) * S + 4}
            y={(y + (i % 2) * (d / 2)) * S + 3}
            width={BAY * S * (wide ? 1 : 0.62) - 8}
            height={(d / 2) * S - 6}
            rx="1.5"
            className={`carton carton-${n % 3}`}
          />
        );
      })}
      {labels && <text x={x * S - 10} y={(y + d / 2) * S + 4} className="plan-label end">{name}</text>}
    </g>
  );
}

function Area({ rect: [x, y, w, d], name, kind, labels }) {
  return (
    <g>
      <rect x={x * S} y={y * S} width={w * S} height={d * S} className={`area area-${kind}`} />
      {kind === 'walkway' && <line x1={x * S} x2={(x + w) * S} y1={(y + d) * S} y2={(y + d) * S} className="area-edge" />}
      {kind === 'charging' && [0, 1, 2].map((i) => (
        <g key={i} transform={`translate(${(x + (w / 3) * (i + 0.5)) * S} ${(y + 0.95) * S})`}>
          <rect x="-15" y="-12" width="30" height="24" rx="3" className="charger" />
          <path d="M1.5-7-4 1h3.2L-1.5 7 4-1H.8z" className="charger-bolt" />
        </g>
      ))}
      {kind === 'dock' && DOORS.map((door) => (
        <g key={door}>
          <rect x={(x + door - 2) * S} y={(y + d - 0.5) * S} width={4 * S} height={0.5 * S} className="dock-door" />
          <path d={`M${(x + door - 2) * S} ${(y + d - 1.6) * S}v${1.1 * S}M${(x + door + 2) * S} ${(y + d - 1.6) * S}v${1.1 * S}`} className="dock-line" />
        </g>
      ))}
      {labels && <text x={(x + (kind === 'charging' ? w / 2 : 0.8)) * S} y={kind === 'charging' ? (y + 2.4) * S : (y + 1) * S + 4} className={`plan-label ${kind === 'charging' ? 'middle' : ''}`}>{name}</text>}
    </g>
  );
}

export default memo(function FloorPlan({ floor, labels }) {
  const [W, H] = [floor.width * S, floor.height * S];
  const [left, right] = [Math.min(...floor.racks.map((r) => r.rect[0])), Math.max(...floor.racks.map((r) => r.rect[0] + r.rect[2]))];
  return (
    <>
      <rect width={W} height={H} className="floor-bg" />
      {floor.areas.map((a) => <Area key={a.name} {...a} labels={labels} />)}
      {floor.aisles.map((a) => (
        <g key={a.name}>
          <line x1={left * S} x2={right * S} y1={a.y * S} y2={a.y * S} className="aisle-line" />
          {labels && <text x={(right + 3) * S} y={a.y * S + 4} className="plan-label">{a.name}</text>}
        </g>
      ))}
      {floor.racks.map((r, i) => <Rack key={r.name} {...r} seed={i} labels={labels} />)}
    </>
  );
});
