import { address, appendTransactionMessageInstruction, createKeyPairSignerFromBytes, createSolanaRpc, createTransactionMessage, getBase58Encoder, getBase64EncodedWireTransaction, getSignatureFromTransaction, pipe, setTransactionMessageFeePayerSigner, setTransactionMessageLifetimeUsingBlockhash, signTransactionMessageWithSigners } from '@solana/kit';
import { MEMO_PROGRAM_ADDRESS } from '@x402/svm';

/** Writes a memo signed by the operator's own fee wallet. It moves no funds beyond the network fee. */
export async function postMemo(rpcUrl: string, secretBase58: string, text: string): Promise<string> {
  const signer = await createKeyPairSignerFromBytes(getBase58Encoder().encode(secretBase58));
  const rpc = createSolanaRpc(rpcUrl);
  const { value: blockhash } = await rpc.getLatestBlockhash().send();
  const msg = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(signer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
    (m) => appendTransactionMessageInstruction({ programAddress: address(MEMO_PROGRAM_ADDRESS), data: new TextEncoder().encode(text) }, m),
  );
  const tx = await signTransactionMessageWithSigners(msg);
  await rpc.sendTransaction(getBase64EncodedWireTransaction(tx), { encoding: 'base64' }).send();
  return getSignatureFromTransaction(tx);
}
