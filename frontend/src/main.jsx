import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { AuthProvider } from './context/Auth';
import { LiveDataProvider } from './context/LiveData';
import '@fontsource-variable/geist';
import './index.css';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <LiveDataProvider>
          <App />
        </LiveDataProvider>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
);
