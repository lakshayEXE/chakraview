const WIDTH = 300;

export default function Sparkline({ data = [], color = 'var(--vehicle)', height = 72, min, max, zero = false }) {
  if (data.length < 2) return <div className="spark-empty" style={{ height }}>Waiting for data</div>;
  const lo = Math.min(min ?? Infinity, ...data, zero ? 0 : Infinity);
  const hi = Math.max(max ?? -Infinity, ...data, zero ? 0 : -Infinity);
  const span = hi - lo || 1;
  const y = (v) => height - 4 - ((v - lo) / span) * (height - 8);
  const points = data.map((v, i) => `${(i / (data.length - 1)) * WIDTH},${y(v)}`).join(' ');
  return (
    <svg className="spark" viewBox={`0 0 ${WIDTH} ${height}`} preserveAspectRatio="none" style={{ height }}>
      {zero && <line x1="0" x2={WIDTH} y1={y(0)} y2={y(0)} className="spark-zero" />}
      <polyline points={points} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
