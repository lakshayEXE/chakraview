import { createContext, useContext, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { useAuth } from './Auth';

const DROP_GRACE = 800;
const LiveDataContext = createContext({ state: null, online: false });

export function LiveDataProvider({ children }) {
  const { check, arrive } = useAuth();
  const [state, setState] = useState(null);
  const [online, setOnline] = useState(false);

  useEffect(() => {
    const socket = io();
    let drop;
    socket.on('connect', () => { clearTimeout(drop); setOnline(true); });
    socket.on('disconnect', (reason) => {
      clearTimeout(drop);
      drop = setTimeout(() => setOnline(false), DROP_GRACE);
      if (reason === 'io server disconnect') socket.connect();
    });
    socket.on('connect_error', (err) => { if (err.message === 'unauthorized') check(); });
    socket.on('state', setState);
    socket.once('state', arrive);
    return () => { socket.disconnect(); clearTimeout(drop); };
  }, [check, arrive]);

  return <LiveDataContext.Provider value={{ state, online }}>{children}</LiveDataContext.Provider>;
}

export const useLiveData = () => useContext(LiveDataContext);
