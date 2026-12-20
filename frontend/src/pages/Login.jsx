import { useState } from 'react';
import '@fontsource-variable/geist';
import Field from '../components/Field';
import WarehouseScene from '../components/WarehouseScene';
import { useAuth } from '../context/Auth';
import { send } from '../lib/api';

export default function Login({ offline, noAccounts }) {
  const { setUser } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    send('POST', '/login', { username, password })
      .then(({ user }) => setUser(user))
      .catch((err) => {
        setError(err.message);
        setPassword('');
        setBusy(false);
      });
  };

  const message = error ?? (offline ? 'Unable to connect. Retrying…' : null);

  return (
    <div className="login">
      <section className="login-hero">
        <WarehouseScene />
        <div className="login-brand">
          <span className="brand-mark" />
          <span>CHAKRAVIEW</span>
        </div>
        <div className="login-pitch">
          <h2>Vehicles stop before they reach your people.</h2>
          <p>Live safety for factory and warehouse floors, even where people can’t see or hear a vehicle.</p>
        </div>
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
          <Field label="Username" value={username} onChange={setUsername} autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus required />
          <Field label="Password" type="password" value={password} onChange={setPassword} autoComplete="current-password" required />
          {message && <p className="form-error" role="alert">{message}</p>}
          <button className="login-submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        </form>
      </main>
    </div>
  );
}
