import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Registra il service worker per installazione PWA e utilizzo offline
registerSW({ immediate: true });

createRoot(document.getElementById('root')!).render(<App />);
