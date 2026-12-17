import { createContext, useContext, useEffect, useState } from 'react';
import { io } from 'socket.io-client';

export const API_URL = import.meta.env.VITE_API_URL || '';

const LiveDataContext = createContext({ state: null, online: false });

export function LiveDataProvider({ children }) {
  const [state, setState] = useState(null);
  const [online, setOnline] = useState(false);

  useEffect(() => {
    const socket = API_URL ? io(API_URL) : io();
    socket.on('connect', () => setOnline(true));
    socket.on('disconnect', () => setOnline(false));
    socket.on('state', setState);
    return () => socket.disconnect();
  }, []);

  return <LiveDataContext.Provider value={{ state, online }}>{children}</LiveDataContext.Provider>;
}

export const useLiveData = () => useContext(LiveDataContext);
