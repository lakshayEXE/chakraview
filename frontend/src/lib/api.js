import { useEffect, useState } from 'react';
import { API_URL } from '../context/LiveData';

export function useApi(path, refreshMs) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let live = true;
    const load = () =>
      fetch(`${API_URL}/api${path}`)
        .then(async (res) => {
          const body = await res.json();
          if (!res.ok) throw new Error(body.error);
          if (live) { setData(body); setError(null); }
        })
        .catch((err) => live && setError(err.message || 'History could not be loaded'));
    load();
    const timer = refreshMs ? setInterval(load, refreshMs) : null;
    return () => { live = false; clearInterval(timer); };
  }, [path, refreshMs]);

  return { data, error };
}
