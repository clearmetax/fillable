import '@fontsource-variable/familjen-grotesk';
import '@fontsource-variable/onest';
import '@fontsource-variable/red-hat-mono';
import { Component, lazy, StrictMode, Suspense, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { App, type Session } from './App';
import { api, type Config } from './api';
import './style.css';

const WithPrivy = lazy(() => import('./WithPrivy'));
const none: Session = { enabled: false, signedIn: false, label: '', login() {}, logout() {}, token: async () => null };
const root = createRoot(document.getElementById('root')!);
class Guard extends Component<{ children: ReactNode }, { broke: boolean }> {
  override state = { broke: false };
  static getDerivedStateFromError() { return { broke: true }; }
  override render() { return this.state.broke ? <main><p className="error" role="alert">This page hit an error and stopped.</p><button onClick={() => location.reload()}>Reload</button></main> : this.props.children; }
}
async function boot() {
  root.render(<main><p className="note">Loading…</p></main>);
  try {
    const cfg = await api<Config>('/v1/config');
    root.render(<StrictMode><Guard><Suspense fallback={<main><p className="note">Loading sign-in…</p></main>}>{cfg.privyAppId ? <WithPrivy cfg={cfg} /> : <App cfg={cfg} session={none} />}</Suspense></Guard></StrictMode>);
  } catch (e) {
    root.render(<main><p className="error">{(e as Error).message}</p><button onClick={() => void boot()}>Retry</button></main>);
  }
}
void boot();
