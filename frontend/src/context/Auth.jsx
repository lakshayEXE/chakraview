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
  const [leaver, setLeaver] = useState(null);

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
  const arrive = useCallback(() => setEntry((now) => (now === 'loading' ? 'ready' : now)), []);
  const settle = useCallback(() => { setEntry(null); setLeaver(null); }, []);
  const signOut = useCallback(
    () =>
      send('POST', '/logout')
        .then(() => {
          setLeaver(session?.user ?? null);
          setEntry('leaving');
          setUser(null);
        })
        .catch(check),
    [check, setUser, session]
  );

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
      : entry ? setTimeout(settle, ENTRY_LIMIT)
      : setTimeout(() => { delete page.entry; }, SETTLE);
    return () => clearTimeout(timer);
  }, [entry, arrive, settle]);

  if (!session && !failed) return null;
  const user = session?.user ?? leaver;
  return (
    <AuthContext.Provider value={{ user, setUser, signIn, arrive, signOut, check }}>
      {user && children}
      {(!user || entry) && <Login offline={failed} noAccounts={!!session?.noAccounts} entry={entry} onSettled={settle} />}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
