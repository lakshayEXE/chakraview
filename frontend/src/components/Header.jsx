import { Link, NavLink } from 'react-router-dom';
import { useLiveData } from '../context/LiveData';

const LINKS = [
  ['/', 'Overview'],
  ['/vehicles', 'Vehicles'],
  ['/workers', 'Workers'],
  ['/incidents', 'Incidents'],
  ['/report', 'Shift report'],
  ['/equipment', 'Equipment'],
];

export default function Header() {
  const { state, online } = useLiveData();
  const hardware = (state?.nodes ?? []).filter((n) => n.source === 'hardware');
  const hardwareOnline = hardware.filter((n) => n.connected).length;
  const cloud = state?.settings.mock ? 'local test broker' : 'AWS IoT Core';

  return (
    <header className="header">
      <div className="header-inner">
        <Link to="/" className="brand">
          <span className="brand-mark" />
          CHAKRAVIEW
        </Link>
        <nav className="nav">
          {LINKS.map(([to, label]) => (
            <NavLink key={to} to={to} end={to === '/'}>
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="header-status">
          {state?.feed?.active && <span className="pill pill-live">Shift running</span>}
          {hardware.length > 0 && <span className="pill">Hardware · {hardwareOnline}/{hardware.length} online</span>}
          {!online ? (
            <span className="pill pill-bad">Dashboard offline</span>
          ) : state && state.settings.cloudConnected ? (
            <span className="pill pill-ok">
              <i className="live-dot" />
              Connected to {cloud}
            </span>
          ) : (
            state && <span className="pill pill-bad">Not connected to {cloud}</span>
          )}
        </div>
      </div>
    </header>
  );
}
