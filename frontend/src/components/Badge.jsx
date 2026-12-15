export default function Badge({ tone = 'neutral', children }) {
  return <span key={`${tone}-${typeof children === 'string' ? children : ''}`} className={`badge badge-${tone}`}>{children}</span>;
}
