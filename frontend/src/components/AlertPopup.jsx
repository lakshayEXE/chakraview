import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveData } from '../context/LiveData';
import { ago, percent } from '../lib/format';

const TITLES = { fall: 'Worker fall detected', sos: 'Worker not moving after a fall', 'vehicle-battery': 'Vehicle battery critical' };
const keyOf = (e) => `${e.id}-${e.at}`;

function beep() {
  try {
    const ctx = new AudioContext();
    const gain = ctx.createGain();
    gain.gain.value = 0.15;
    gain.connect(ctx.destination);
    [0, 0.25].forEach((at) => {
      const osc = ctx.createOscillator();
      osc.frequency.value = 880;
      osc.connect(gain);
      osc.start(ctx.currentTime + at);
      osc.stop(ctx.currentTime + at + 0.15);
    });
    setTimeout(() => ctx.close(), 1000);
  } catch {}
}

function statusOf(e, state) {
  if (e.workerId) {
    const w = state.workers.find((x) => x.id === e.workerId);
    if (!w) return null;
    if (w.sos) return { tone: 'danger', text: 'Not moving, send help now' };
    if (w.activity === 'fall') return { tone: 'danger', text: 'Down, watching for movement' };
    return { tone: 'success', text: 'Moving again' };
  }
  const v = state.vehicles.find((x) => x.id === e.vehicleId);
  if (!v) return null;
  return { tone: v.lowBattery ? 'danger' : 'success', text: `Battery now ${percent(v.battery)}` };
}

export default function AlertPopup() {
  const { state } = useLiveData();
  const seen = useRef(null);
  const [queue, setQueue] = useState([]);

  useEffect(() => {
    if (!state) return;
    const alerts = state.events.filter((e) => TITLES[e.type]);
    if (!seen.current) {
      seen.current = new Set(alerts.map(keyOf));
      return;
    }
    const fresh = alerts.filter((e) => !seen.current.has(keyOf(e)));
    if (!fresh.length) return;
    fresh.forEach((e) => seen.current.add(keyOf(e)));
    const replaced = (old) => fresh.some((e) => e.type === 'sos' && old.type === 'fall' && old.workerId === e.workerId);
    setQueue((q) => [...fresh, ...q.filter((old) => !replaced(old))]);
    beep();
  }, [state]);

  if (!queue.length) return null;
  const dismiss = (key) => setQueue((q) => q.filter((e) => keyOf(e) !== key));

  return (
    <div className="alert-backdrop">
      <div className="alert-dialog" role="alertdialog" aria-modal="true" aria-labelledby="alert-title">
        <div className="alert-head">
          <span className="alert-icon">!</span>
          <h2 id="alert-title">{queue.length === 1 ? TITLES[queue[0].type] : `${queue.length} alerts need attention`}</h2>
        </div>
        <ul className="alert-items">
          {queue.map((e) => {
            const status = statusOf(e, state);
            const link = e.workerId ? `/workers/${e.workerId}` : `/vehicles/${e.vehicleId}`;
            return (
              <li key={keyOf(e)} className="alert-item">
                <div className="alert-text">
                  {queue.length > 1 && <span className="alert-type">{TITLES[e.type]}</span>}
                  <strong>{e.text}</strong>
                  {status && <span className={`text-${status.tone}`}>{status.text}</span>}
                  <time>{ago(e.at)}</time>
                </div>
                <div className="alert-buttons">
                  <Link to={link} className="button" onClick={() => dismiss(keyOf(e))}>
                    View {e.workerId ? 'worker' : 'vehicle'}
                  </Link>
                  <button autoFocus={queue.length === 1} onClick={() => dismiss(keyOf(e))}>Acknowledge</button>
                </div>
              </li>
            );
          })}
        </ul>
        {queue.length > 1 && (
          <div className="alert-footer">
            <button className="primary" autoFocus onClick={() => setQueue([])}>Acknowledge all</button>
          </div>
        )}
      </div>
    </div>
  );
}
