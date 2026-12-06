import { useEffect, useState } from 'react';
import { api, type Signed } from './api';
import type { Session } from './App';
import { forgetReceipts, localReceipts, merge } from './history';

export function History({ session, latest, onOpen }: { session: Session; latest: Signed | undefined; onOpen(r: Signed): void }) {
  const [account, setAccount] = useState<Signed[]>([]);
  const [local, setLocal] = useState(localReceipts);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState<string>();
  const [tries, setTries] = useState(0);
  const auth = async () => ({ authorization: `Bearer ${await session.token()}` });

  useEffect(() => setLocal(localReceipts()), [latest]);
  useEffect(() => {
    let live = true;
    setError(undefined);
    if (!session.signedIn) { setAccount([]); return; }
    void (async () => {
      try {
        const r = await api<{ receipts: Signed[] }>('/v1/receipts', undefined, await auth());
        if (live) setAccount(r.receipts);
      } catch (e) { if (live) setError((e as Error).message); }
    })();
    return () => { live = false; };
  }, [session.signedIn, latest, tries]);

  async function add(r: Signed) {
    setBusy(r.data.id); setError(undefined);
    try { await api('/v1/receipts', { receipt: r }, await auth()); setAccount((a) => merge([r], a)); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(undefined); }
  }
  const saved = new Set(account.map((r) => r.data.id));
  const all = merge(local, account);
  return (
    <section className="glass panel history" aria-label="Your receipts">
      <h2>Your receipts</h2>
      <p className="note">{session.signedIn ? 'Receipts you print while signed in are saved to your account.' : session.enabled ? 'Kept in this browser. Sign in to save new receipts to your account.' : 'Kept in this browser.'}</p>
      {error && <p className="error" role="alert">{error} <button type="button" className="ghost small" onClick={() => setTries((n) => n + 1)}>Retry</button></p>}
      {all.length === 0 ? <p className="note">None yet.</p> : (
        <ul>
          {all.map((r) => (
            <li key={r.data.id}>
              <button type="button" className="open" aria-current={latest?.data.id === r.data.id || undefined} onClick={() => onOpen(r)}>
                <b>{r.data.symbol}</b><span>{r.data.tier}</span><time dateTime={r.data.issuedAt}>{new Date(r.data.issuedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</time>
              </button>
              {session.signedIn && !saved.has(r.data.id) && <button type="button" className="ghost small" disabled={busy === r.data.id} onClick={() => void add(r)}>Add to account</button>}
            </li>
          ))}
        </ul>
      )}
      {local.length > 0 && <button type="button" className="ghost small" onClick={() => { forgetReceipts(); setLocal([]); }}>Clear this browser's copies</button>}
    </section>
  );
}
