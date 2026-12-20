const SIZES = [10, 25, 50];

function pageList(page, pages) {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const near = [page - 1, page, page + 1].filter((p) => p > 1 && p < pages);
  const list = [1, ...near, pages];
  return list.flatMap((p, i) => (i && p - list[i - 1] > 1 ? ['…', p] : [p]));
}

export default function Pager({ page, size, total, onPage, onSize }) {
  const pages = Math.max(1, Math.ceil(total / size));
  const from = total ? (page - 1) * size + 1 : 0;
  const to = Math.min(total, page * size);

  return (
    <div className="pager">
      <span className="muted">Showing <strong>{from}–{to}</strong> of <strong>{total}</strong></span>
      <div className="pager-controls">
        {onSize && <label className="pager-size muted">
          Rows
          <select value={size} onChange={(e) => onSize(Number(e.target.value))}>
            {SIZES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>}
        <nav className="pager-pages" aria-label="Pages">
          <button className="pager-btn" onClick={() => onPage(page - 1)} disabled={page <= 1} aria-label="Previous page">‹</button>
          {pageList(page, pages).map((p, i) => p === '…'
            ? <span key={`gap-${i}`} className="pager-gap">…</span>
            : <button key={p} className={p === page ? 'pager-btn active' : 'pager-btn'} onClick={() => onPage(p)} aria-current={p === page ? 'page' : undefined}>{p}</button>)}
          <button className="pager-btn" onClick={() => onPage(page + 1)} disabled={page >= pages} aria-label="Next page">›</button>
        </nav>
      </div>
    </div>
  );
}
