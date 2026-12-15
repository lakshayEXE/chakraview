export default function Loading() {
  return (
    <div className="page skeleton" aria-busy="true" aria-label="Connecting to the live system">
      <div className="sk sk-title" />
      <div className="sk sk-stats" />
      <div className="grid-2">
        <div className="sk sk-card" />
        <div className="sk sk-card" />
      </div>
    </div>
  );
}
