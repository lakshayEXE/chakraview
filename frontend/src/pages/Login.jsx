import { useEffect, useRef, useState } from 'react';
import Field from '../components/Field';
import WarehouseScene from '../components/WarehouseScene';
import { useAuth } from '../context/Auth';
import { send } from '../lib/api';
import { useEntry } from '../lib/entry';

export default function Login({ offline, noAccounts, entry, onSettled }) {
  const { signIn } = useAuth();
  const root = useRef(null);
  useEntry(root, { ready: 'in', leaving: 'out' }[entry], onSettled);
  useEffect(() => { if (!entry) root.current.querySelector('input').focus(); }, [entry]);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    send('POST', '/login', { username, password })
      .then(({ user }) => signIn(user))
      .catch((err) => {
        setError(err.message);
        setPassword('');
        setBusy(false);
      });
  };

  const message = error ?? (offline ? 'Unable to connect. Retrying…' : null);

  return (
    <div ref={root} className={entry ? 'login over' : 'login'} inert={!!entry} style={entry === 'leaving' ? { opacity: 0 } : undefined}>
      <section className="login-hero">
        <WarehouseScene />
        <div className="login-brand">
          <span className="brand-mark" />
          <span>CHAKRAVIEW</span>
        </div>
        <p className="login-pitch">Live safety monitoring for blind spots and loud areas in factories and warehouses.</p>
      </section>
      <main className="login-sheet">
        <form className="login-form" onSubmit={submit}>
          <div>
            <h1>Sign in</h1>
            <p>Plant manager access</p>
          </div>
          {noAccounts && (
            <p className="login-note">No accounts have been set up.</p>
          )}
          <Field label="Username" value={username} onChange={setUsername} autoComplete="username" autoCapitalize="none" spellCheck={false} required />
          <Field label="Password" type="password" value={password} onChange={setPassword} autoComplete="current-password" required />
          {message && <p className="form-error" role="alert">{message}</p>}
          <button className="login-submit" disabled={busy}>{busy ? <><i className="spinner" />Signing in</> : 'Sign in'}</button>
        </form>
      </main>
      {entry && <div className="login-wash" />}
    </div>
  );
}
