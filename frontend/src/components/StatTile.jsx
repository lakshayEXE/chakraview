import { useEffect, useRef, useState } from 'react';

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function useTween(value) {
  const current = useRef(typeof value === 'number' ? 0 : value);
  const [shown, setShown] = useState(current.current);
  useEffect(() => {
    const a = current.current;
    const show = (v) => setShown((current.current = v));
    if (typeof value !== 'number' || typeof a !== 'number' || a === value || still()) return show(value);
    const start = performance.now();
    const round = Number.isInteger(value) ? Math.round : (x) => Math.round(x * 10) / 10;
    let raf;
    const step = (now) => {
      const k = Math.min(1, (now - start) / 600);
      show(round(a + (value - a) * (1 - (1 - k) ** 3)));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return shown;
}

export default function StatTile({ label, value, sub, tone }) {
  const shown = useTween(value);
  return (
    <div className={`stat ${tone ? `stat-${tone}` : ''}`}>
      <span className="stat-label">{label}</span>
      <span key={typeof value === 'number' ? 'n' : value} className="stat-value">{shown}</span>
      {sub && <span className="stat-sub">{sub}</span>}
    </div>
  );
}
