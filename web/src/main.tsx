import '@fontsource-variable/inter';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/600.css';
import '@fontsource/instrument-serif/400.css';
import '@fontsource/instrument-serif/400-italic.css';
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { App, type Session } from './App';
import { api, type Config } from './api';
import './style.css';

const WithPrivy = lazy(() => import('./WithPrivy'));
const none: Session = { enabled: false, signedIn: false, label: '', login() {}, logout() {}, token: async () => null };
const root = createRoot(document.getElementById('root')!);
async function boot() {
  root.render(<main><p className="note">Loading…</p></main>);
  try {
    const cfg = await api<Config>('/v1/config');
    root.render(<StrictMode><Suspense fallback={<main><p className="note">Loading sign-in…</p></main>}>{cfg.privyAppId ? <WithPrivy cfg={cfg} /> : <App cfg={cfg} session={none} />}</Suspense></StrictMode>);
  } catch (e) {
    root.render(<main><p className="error">{(e as Error).message}</p><button onClick={() => void boot()}>Retry</button></main>);
  }
}
void boot();
