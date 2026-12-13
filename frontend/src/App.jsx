import { Route, Routes } from 'react-router-dom';
import AlertPopup from './components/AlertPopup';
import Header from './components/Header';
import Equipment from './pages/Equipment';
import Home from './pages/Home';
import Incidents from './pages/Incidents';
import Report from './pages/Report';
import Vehicle from './pages/Vehicle';
import Vehicles from './pages/Vehicles';
import Worker from './pages/Worker';
import Workers from './pages/Workers';

export default function App() {
  return (
    <>
      <Header />
      <AlertPopup />
      <main className="main">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/vehicles" element={<Vehicles />} />
          <Route path="/vehicles/:id" element={<Vehicle />} />
          <Route path="/workers" element={<Workers />} />
          <Route path="/workers/:id" element={<Worker />} />
          <Route path="/incidents" element={<Incidents />} />
          <Route path="/report" element={<Report />} />
          <Route path="/equipment" element={<Equipment />} />
          <Route path="*" element={<p className="empty">Page not found</p>} />
        </Routes>
      </main>
    </>
  );
}
