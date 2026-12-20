import { useState } from 'react';
import Card from '../components/Card';
import Field from '../components/Field';
import { useAuth } from '../context/Auth';
import { send } from '../lib/api';

function useForm() {
  const { setUser, check } = useAuth();
  const [status, setStatus] = useState({});
  const save = (path, body, done, after) => {
    setStatus({ busy: true });
    send('PUT', path, body)
      .then(({ user }) => { setUser(user); setStatus({ done }); after?.(); })
      .catch((err) => { if (err.status === 401) check(); setStatus({ error: err.message }); });
  };
  return { status, setStatus, save };
}

function Result({ status }) {
  if (status.error) return <p className="form-error" role="alert">{status.error}</p>;
  if (status.done) return <p className="text-success" role="status">{status.done}</p>;
  return null;
}

function NameForm() {
  const { user } = useAuth();
  const [name, setName] = useState(user.name);
  const { status, save } = useForm();
  const submit = (e) => {
    e.preventDefault();
    save('/account/name', { name }, 'Name saved');
  };
  return (
    <Card title="Your details">
      <form className="form" onSubmit={submit}>
        <Field label="Username" value={user.username} onChange={() => {}} disabled />
        <Field label="Full name" value={name} onChange={setName} autoComplete="name" maxLength={60} required />
        <Result status={status} />
        <button className="primary" disabled={status.busy || !name.trim() || name.trim() === user.name}>Save name</button>
      </form>
    </Card>
  );
}

function PasswordForm() {
  const { user } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const { status, setStatus, save } = useForm();
  const submit = (e) => {
    e.preventDefault();
    if (next !== again) return setStatus({ error: 'The two new passwords are different' });
    save('/account/password', { current, next }, 'Password changed. Other devices have been signed out.', () => {
      setCurrent('');
      setNext('');
      setAgain('');
    });
  };
  return (
    <Card title="Change password">
      <form className="form" onSubmit={submit}>
        <input type="text" name="username" value={user.username} autoComplete="username" readOnly hidden />
        <Field label="Current password" type="password" value={current} onChange={setCurrent} autoComplete="current-password" required />
        <Field label="New password" type="password" value={next} onChange={setNext} autoComplete="new-password" minLength={8} hint="At least 8 characters" required />
        <Field label="New password again" type="password" value={again} onChange={setAgain} autoComplete="new-password" required />
        <Result status={status} />
        <button className="primary" disabled={status.busy}>Change password</button>
      </form>
    </Card>
  );
}

export default function Account() {
  const { user, signOut } = useAuth();
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>My account</h1>
          <p className="muted">Signed in as {user.name}</p>
        </div>
        <button onClick={signOut}>Sign out</button>
      </div>
      <div className="grid-2 account-grid">
        <NameForm />
        <PasswordForm />
      </div>
    </div>
  );
}
