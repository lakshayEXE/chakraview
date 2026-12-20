import { useEffect, useState } from 'react';
import { useLiveData } from '../context/LiveData';
import { send } from '../lib/api';

export default function TableMode() {
  const { state } = useLiveData();
  const [failed, setFailed] = useState(false);
  const on = state?.settings.tableMode ?? false;

  useEffect(() => {
    const onKey = (e) => {
      if (!e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || e.repeat || e.key.toLowerCase() !== 't') return;
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
      send('POST', '/table-mode', { on: !on })
        .then(() => setFailed(false))
        .catch(() => setFailed(true));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [on]);

  useEffect(() => {
    if (!failed) return;
    const timer = setTimeout(() => setFailed(false), 4000);
    return () => clearTimeout(timer);
  }, [failed]);

  if (!failed) return null;
  return <div className="table-mode" role="status">Table mode could not be changed</div>;
}
