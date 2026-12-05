import { useEffect, useState } from 'react';
import { getWallets } from '@wallet-standard/app';
import { connect, solanaWallets, type Payer } from './wallet';

export function WalletButton({ network, payer, onChange }: { network: string; payer: Payer | undefined; onChange(p: Payer | undefined): void }) {
  const [wallets, setWallets] = useState(solanaWallets);
  const [error, setError] = useState<string>();
  useEffect(() => {
    const refresh = () => setWallets(solanaWallets());
    refresh();
    return getWallets().on('register', refresh);
  }, []);
  if (payer) return <p className="note">{payer.name} {payer.address.slice(0, 4)}…{payer.address.slice(-4)} pays in USDC ({network}) once free receipts run out. <button type="button" className="ghost small" onClick={() => onChange(undefined)}>Disconnect</button></p>;
  return (
    <div className="actions">
      {wallets.length === 0 && <p className="note">To pay per receipt, install a Solana wallet such as Phantom or Solflare.</p>}
      {wallets.map((w) => <button type="button" className="ghost small" key={w.name} onClick={() => { setError(undefined); connect(w, network).then(onChange, (e: Error) => setError(e.message)); }}>Pay with {w.name}</button>)}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
