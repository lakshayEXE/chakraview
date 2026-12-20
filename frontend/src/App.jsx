import { useEffect, useState } from 'react';
import { Route, Routes } from 'react-router-dom';
import AlertPopup from './components/AlertPopup';
import Sidebar from './components/Sidebar';
import TableMode from './components/TableMode';
import Account from './pages/Account';
import Dashboard from './pages/Dashboard';
import Equipment from './pages/Equipment';
import History from './pages/History';
import Incidents from './pages/Incidents';
import Overview from './pages/Overview';
import Report from './pages/Report';
import Shift from './pages/Shift';
import Vehicle from './pages/Vehicle';
import Vehicles from './pages/Vehicles';
import Worker from './pages/Worker';
import Workers from './pages/Workers';

export default function App() {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('sidebar') === 'closed');
  const toggle = () => setCollapsed((c) => !c);

  useEffect(() => localStorage.setItem('sidebar', collapsed ? 'closed' : 'open'), [collapsed]);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === '[' && !e.metaKey && !e.ctrlKey && !['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) toggle();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className={collapsed ? 'shell collapsed' : 'shell'}>
      <Sidebar collapsed={collapsed} onToggle={toggle} />
      <AlertPopup />
      <TableMode />
      <main className="main">
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/overview" element={<Overview />} />
          <Route path="/vehicles" element={<Vehicles />} />
          <Route path="/vehicles/:id" element={<Vehicle />} />
          <Route path="/workers" element={<Workers />} />
          <Route path="/workers/:id" element={<Worker />} />
          <Route path="/incidents" element={<Incidents />} />
          <Route path="/report" element={<Report />} />
          <Route path="/history" element={<History />} />
          <Route path="/history/:id" element={<Shift />} />
          <Route path="/equipment" element={<Equipment />} />
          <Route path="/account" element={<Account />} />
          <Route path="*" element={<p className="empty">Page not found</p>} />
        </Routes>
      </main>
    </div>
  );
}
