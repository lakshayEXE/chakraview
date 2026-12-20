import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { send } from '../lib/api';
import Login from '../pages/Login';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [failed, setFailed] = useState(false);

  const check = useCallback(
    () =>
      send('GET', '/session')
        .then((next) => { setSession(next); setFailed(false); })
        .catch(() => setFailed(true)),
    []
  );
  const setUser = useCallback((user) => setSession({ user, noAccounts: false }), []);
  const signOut = useCallback(() => send('POST', '/logout').then(() => setUser(null)).catch(check), [check, setUser]);

  useEffect(() => { check(); }, [check]);
  useEffect(() => {
    if (!failed && !session?.noAccounts) return;
    const timer = setInterval(check, 3000);
    return () => clearInterval(timer);
  }, [failed, session?.noAccounts, check]);

  if (!session && !failed) return null;
  return (
    <AuthContext.Provider value={{ user: session?.user ?? null, setUser, signOut, check }}>
      {session?.user ? children : <Login offline={failed} noAccounts={!!session?.noAccounts} />}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
