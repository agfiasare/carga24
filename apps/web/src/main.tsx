import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './estilos/globales.css';
import { registrarServiceWorker } from './pwa';

const raiz = document.getElementById('root');
if (!raiz) throw new Error('No se encontró el elemento #root');

registrarServiceWorker();

createRoot(raiz).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
