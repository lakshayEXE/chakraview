import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { send } from '../lib/api';
import Login from '../pages/Login';

const AuthContext = createContext(null);
const DATA_WAIT = 1500;
const ENTRY_LIMIT = 3000;
const SETTLE = 1100;

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [failed, setFailed] = useState(false);
  const [entry, setEntry] = useState(null);

  const check = useCallback(
    () =>
      send('GET', '/session')
        .then((next) => { setSession(next); setFailed(false); })
        .catch(() => setFailed(true)),
    []
  );
  const setUser = useCallback((user) => setSession({ user, noAccounts: false }), []);
  const signIn = useCallback((user) => {
    document.documentElement.dataset.entry = 'wait';
    setEntry('loading');
    setUser(user);
  }, [setUser]);
  const arrive = useCallback(() => setEntry((now) => now && 'ready'), []);
  const signOut = useCallback(() => send('POST', '/logout').then(() => setUser(null)).catch(check), [check, setUser]);

  useEffect(() => { check(); }, [check]);
  useEffect(() => {
    if (!failed && !session?.noAccounts) return;
    const timer = setInterval(check, 3000);
    return () => clearInterval(timer);
  }, [failed, session?.noAccounts, check]);

  useEffect(() => {
    const page = document.documentElement.dataset;
    if (!entry && page.entry) page.entry = 'play';
    const timer =
      entry === 'loading' ? setTimeout(arrive, DATA_WAIT)
      : entry === 'ready' ? setTimeout(() => setEntry(null), ENTRY_LIMIT)
      : setTimeout(() => { delete page.entry; }, SETTLE);
    return () => clearTimeout(timer);
  }, [entry, arrive]);

  if (!session && !failed) return null;
  const user = session?.user ?? null;
  return (
    <AuthContext.Provider value={{ user, setUser, signIn, arrive, signOut, check }}>
      {user && children}
      {(!user || entry) && <Login offline={failed} noAccounts={!!session?.noAccounts} entry={entry} onEntered={() => setEntry(null)} />}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
