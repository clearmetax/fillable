// Pays for one real receipt on Solana devnet. Test money only. TIER=full buys the five-line receipt.
//   FILLABLE_URL=http://localhost:8787 npx tsx scripts/devnet-pay.ts devnet-wallets.json <mint>
import { readFileSync } from 'node:fs';
import { createKeyPairSignerFromBytes, getBase58Encoder } from '@solana/kit';
import { x402Client } from '@x402/core/client';
import { decodePaymentRequiredHeader, decodePaymentResponseHeader } from '@x402/core/http';
import { wrapFetchWithPayment } from '@x402/fetch';
import { SOLANA_DEVNET_CAIP2, USDC_DEVNET_ADDRESS } from '@x402/svm';
import { ExactSvmScheme } from '@x402/svm/exact/client';

const [file = 'devnet-wallets.json', mint = 'So11111111111111111111111111111111111111112'] = process.argv.slice(2);
const full = process.env.TIER === 'full';
const limit = full ? 150000 : 20000;
const wallets = JSON.parse(readFileSync(file, 'utf8'));
const signer = await createKeyPairSignerFromBytes(getBase58Encoder().encode(wallets.payer.secretBase58));
const client = new x402Client().register(SOLANA_DEVNET_CAIP2 as `${string}:${string}`, new ExactSvmScheme(signer));
client.onBeforePaymentCreation(async ({ selectedRequirements: r }) =>
  r.network === SOLANA_DEVNET_CAIP2 && r.asset === USDC_DEVNET_ADDRESS && Number(r.amount) <= limit ? undefined : { abort: true as const, reason: `Refusing: not devnet USDC of at most ${limit / 1e6}.` });
const url = `${process.env.FILLABLE_URL ?? 'http://localhost:8787'}/v1/receipt/${full ? 'full' : 'quick'}`;
const init = { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(full ? { mint, callTs: Math.floor(Date.now() / 1000) - 1200 } : { mint }) };
const res = await wrapFetchWithPayment(fetch, client)(url, init);
const body = (await res.json().catch(() => ({}))) as any;
console.log('status', res.status, 'charged', body.charged ?? false);
if (body.receipt?.lines) console.log('measured', Object.fromEntries(Object.entries(body.receipt.lines).map(([k, v]: [string, any]) => [k, v.measured])));
const paid = res.headers.get('payment-response');
if (paid) console.log('settlement', decodePaymentResponseHeader(paid));
const need = res.headers.get('payment-required');
if (need) console.log('refused:', decodePaymentRequiredHeader(need).error);
if (body.error) console.log(body.error);
process.exitCode = paid ? 0 : 1;
