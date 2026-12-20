import { useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../context/Auth';
import { useLiveData } from '../context/LiveData';
import { actionItems } from './NeedsAction';
import Icon from './Icon';

const GROUPS = [
  ['Monitor', [['/', 'Dashboard', 'dashboard'], ['/overview', 'Overview', 'map'], ['/incidents', 'Incidents', 'alert']]],
  ['Fleet & people', [['/vehicles', 'Vehicles', 'vehicle'], ['/workers', 'Workers', 'workers']]],
  ['Operations', [['/report', 'Shift report', 'report'], ['/history', 'Shift history', 'history'], ['/equipment', 'Equipment', 'equipment']]],
];

export default function Sidebar({ collapsed, onToggle }) {
  const { state, online } = useLiveData();
  const { user, signOut } = useAuth();
  const [tip, setTip] = useState(null);
  const actions = state ? actionItems(state) : [];
  const status = online && state?.settings.cloudConnected ? 'Online' : 'Offline';
  const toggleLabel = collapsed ? 'Open sidebar' : 'Close sidebar';

  const hint = (label) => ({
    onMouseEnter: (e) => {
      if (!collapsed) return;
      const r = e.currentTarget.getBoundingClientRect();
      setTip({ label, top: r.top + r.height / 2, left: r.right + 10 });
    },
    onMouseLeave: () => setTip(null),
  });

  return (
    <aside className="sidebar" onMouseLeave={() => setTip(null)}>
      <div className="side-inner">
        <div className="side-head">
          <Link to="/" className="brand" {...hint('CHAKRAVIEW')}>
            <span className="brand-mark" />
            <span className="fade">CHAKRAVIEW</span>
          </Link>
          <button className="side-toggle" onClick={() => { setTip(null); onToggle(); }} aria-label={toggleLabel} aria-expanded={!collapsed} {...hint(`${toggleLabel}  [`)}>
            <Icon name="panel" size={16} />
          </button>
        </div>

        <nav className="side-nav">
          {GROUPS.map(([group, links]) => (
            <div key={group} className="side-group">
              <span className="side-label fade">{group}</span>
              {links.map(([to, label, icon]) => (
                <NavLink key={to} to={to} end={to === '/'} aria-label={label} {...hint(label)}>
                  <Icon name={icon} size={16} />
                  <span className="fade">{label}</span>
                  {to === '/' && actions.length > 0 && <em key={actions.length} className="nav-count">{actions.length}</em>}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        {state && (
          <p className="side-status" {...hint(status)}>
            <i className={`status-dot ${status === 'Online' ? 'on' : ''}`} />
            <span className="fade">{status}</span>
          </p>
        )}

        <div className="side-user">
          <NavLink to="/account" aria-label={`My account, ${user.name}`} {...hint(user.name)}>
            <Icon name="user" size={16} />
            <span className="fade">{user.name}</span>
          </NavLink>
          <button className="side-signout fade" onClick={signOut} aria-label="Sign out" title="Sign out" tabIndex={collapsed ? -1 : 0}>
            <Icon name="logout" size={16} />
          </button>
        </div>
      </div>
      {tip && <span className="side-tip" style={{ top: tip.top, left: tip.left }}>{tip.label}</span>}
    </aside>
  );
}
