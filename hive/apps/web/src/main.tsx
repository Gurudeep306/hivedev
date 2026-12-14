import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@hivedev/tokens/tokens.css';

function App() {
  return <main style={{ padding: 40, fontFamily: 'var(--sans)', color: 'var(--text)' }}>Hive is starting…</main>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
