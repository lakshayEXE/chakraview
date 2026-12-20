import { Children, useEffect, useLayoutEffect, useRef, useState } from 'react';

export default function FitList({ children, paged = false }) {
  const ref = useRef(null);
  const [from, setFrom] = useState(0);
  const [hidden, setHidden] = useState(0);
  const items = Children.toArray(children);
  const start = from < items.length ? from : 0;
  const measure = () => {
    if (!ref.current) return;
    const shown = [...ref.current.children];
    setHidden(shown.filter((li) => li.offsetLeft !== shown[0].offsetLeft).length);
  };

  useLayoutEffect(measure);
  useEffect(() => {
    const observer = new ResizeObserver(measure);
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="fit-list">
      <ul className="events" ref={ref}>{items.slice(start)}</ul>
      {paged && (hidden > 0 || start > 0) && (
        <button className="fit-more" onClick={() => setFrom(hidden ? items.length - hidden : 0)}>
          {hidden ? `+${hidden} more` : 'Back to first'}
        </button>
      )}
    </div>
  );
}
