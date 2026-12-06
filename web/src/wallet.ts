/** Pay per receipt from a browser wallet (Phantom, Solflare, Backpack...) through the Wallet Standard. */
import { address, getTransactionDecoder, getTransactionEncoder, type TransactionModifyingSigner } from '@solana/kit';
import { getWallets } from '@wallet-standard/app';
import type { Wallet, WalletAccount } from '@wallet-standard/base';

const NETS = {
  devnet: { caip: 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1', chain: 'solana:devnet', usdc: '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU' },
  mainnet: { caip: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp', chain: 'solana:mainnet', usdc: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' },
} as const;
type Sign = (input: { account: WalletAccount; transaction: Uint8Array; chain: string }) => Promise<{ signedTransaction: Uint8Array }[]>;

export interface Payer { name: string; address: string; fetchFor(priceUsd: string): Promise<typeof fetch> }
export const solanaWallets = (): Wallet[] => getWallets().get().filter((w) => 'standard:connect' in w.features && 'solana:signTransaction' in w.features) as Wallet[];

export async function connect(wallet: Wallet, network: string): Promise<Payer> {
  const net = network === 'mainnet' ? NETS.mainnet : NETS.devnet;
  const { accounts } = await (wallet.features['standard:connect'] as { connect(): Promise<{ accounts: readonly WalletAccount[] }> }).connect();
  const account = accounts[0];
  if (!account) throw new Error('The wallet shared no Solana account.');
  const sign = (wallet.features['solana:signTransaction'] as { signTransaction: Sign }).signTransaction;
  // Wallets may add their own instructions, so this is a modifying signer: we take back whatever they return.
  const signer: TransactionModifyingSigner = {
    address: address(account.address),
    async modifyAndSignTransactions(transactions) {
      const out = [];
      for (const tx of transactions) {
        const [r] = await sign({ account, chain: net.chain, transaction: new Uint8Array(getTransactionEncoder().encode(tx)) });
        const signed = getTransactionDecoder().decode(r!.signedTransaction);
        out.push({ ...tx, ...signed } as (typeof transactions)[number]);
      }
      return out as never;
    },
  };
  return {
    name: wallet.name,
    address: account.address,
    async fetchFor(priceUsd) {
      const [{ x402Client }, { wrapFetchWithPayment }, { ExactSvmScheme }] = await Promise.all([import('@x402/core/client'), import('@x402/fetch'), import('@x402/svm/exact/client')]);
      const client = new x402Client().register(net.caip, new ExactSvmScheme(signer, { rpcUrl: `${location.origin}/v1/rpc`, transactionVersions: [0] })); // most wallets cannot sign v1 yet
      client.onBeforePaymentCreation(async ({ selectedRequirements: r }) => {
        const limit = Math.round(Number(priceUsd) * 1e6);
        if (r.network !== net.caip || r.asset !== net.usdc || !/^\d+$/.test(r.amount) || Number(r.amount) > limit) {
          return { abort: true as const, reason: 'The server asked for something other than the listed USDC price.' };
        }
        return undefined;
      });
      return wrapFetchWithPayment(fetch, client) as typeof fetch;
    },
  };
}
