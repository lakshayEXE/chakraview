import { useEffect, useState } from 'react';
import { useAuth } from '../context/Auth';

export async function send(method, path, body) {
  const res = await fetch(`/api${path}`, {
    method,
    ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  }).catch(() => { throw new Error('Unable to connect'); });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw Object.assign(new Error(data?.error ?? 'Unable to connect'), { status: res.status });
  return data;
}

export function useApi(path, refreshMs) {
  const { check } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let live = true;
    const load = () =>
      send('GET', path)
        .then((body) => {
          if (live) { setData(body); setError(null); }
        })
        .catch((err) => {
          if (err.status === 401) check();
          if (live) setError(err.message);
        });
    load();
    const timer = refreshMs ? setInterval(load, refreshMs) : null;
    return () => { live = false; clearInterval(timer); };
  }, [path, refreshMs, check]);

  return { data, error };
}
