import { PrivyProvider, usePrivy } from '@privy-io/react-auth';
import { toSolanaWalletConnectors } from '@privy-io/react-auth/solana';
import { App } from './App';
import type { Config } from './api';

const shorten = (a?: string) => (a ? `${a.slice(0, 4)}…${a.slice(-4)}` : '');

function Inner({ cfg }: { cfg: Config }) {
  const p = usePrivy();
  return <App cfg={cfg} session={{
    enabled: p.ready, signedIn: p.authenticated, label: p.user?.google?.email?.split('@')[0] ?? p.user?.email?.address.split('@')[0] ?? shorten(p.user?.wallet?.address),
    login: () => p.login(), logout: () => void p.logout(), token: () => (p.authenticated ? p.getAccessToken() : Promise.resolve(null)),
  }} />;
}
export default function WithPrivy({ cfg }: { cfg: Config }) {
  return (
    <PrivyProvider appId={cfg.privyAppId!} config={{ loginMethods: ['google', 'wallet', 'email'], appearance: { theme: 'dark', accentColor: '#c9f31d', walletChainType: 'solana-only' }, externalWallets: { solana: { connectors: toSolanaWalletConnectors() } } }}>
      <Inner cfg={cfg} />
    </PrivyProvider>
  );
}
