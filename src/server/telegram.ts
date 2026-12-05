import type { Provider } from '../providers/types.js';
import { exitLine } from '../service/receipts.js';
import { mint } from './schemas.js';
import type { Store } from './store.js';

export async function reply(text: string, chat: number, store: Store, provider: () => Provider, synthetic: boolean): Promise<string> {
  const [cmd, address, usd] = text.trim().split(/\s+/);
  if (!cmd?.startsWith('/doorway')) return 'Send: /doorway <mint> [position in USD]';
  const m = mint.safeParse(address);
  const position = usd === undefined ? 1000 : Number(usd);
  if (!m.success || !(position >= 10 && position <= 1_000_000)) return 'Send: /doorway <mint> [position in USD]';
  if (!(await store.take(`tg:${new Date().toISOString().slice(0, 10)}:${chat}`, 1, 10))) return 'Daily limit reached.';
  const p = provider();
  const token = await p.token(m.data);
  const line = await exitLine(p, token, position);
  if (!line.value) return `Doorway not measured: ${line.reason}`;
  const rows = line.value.quotes.map((q) => `Sell ${q.fraction * 100}%: $${q.outUsd.toFixed(2)} of $${q.markUsd.toFixed(2)} marked (${(q.ratio * 100).toFixed(1)}%)`);
  return [`${token.symbol} doorway`, ...rows, synthetic ? 'Synthetic sample data.' : p.attribution, 'Not financial advice.'].join('\n');
}
export function startTelegram(token: string, store: Store, provider: () => Provider, synthetic: boolean) {
  const api = (method: string, body: unknown) => fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(40000) }).then((r) => r.json() as Promise<any>);
  let offset = 0;
  void (async () => {
    for (;;) {
      try {
        const res = await api('getUpdates', { offset, timeout: 30 });
        if (!res.ok) await new Promise((r) => setTimeout(r, 10000));
        for (const u of res.result ?? []) {
          offset = u.update_id + 1;
          const msg = u.message;
          if (typeof msg?.text !== 'string') continue;
          const out = await reply(msg.text, msg.chat.id, store, provider, synthetic).catch(() => 'That token could not be measured.');
          await api('sendMessage', { chat_id: msg.chat.id, text: out });
        }
      } catch { await new Promise((r) => setTimeout(r, 5000)); } // never log the URL: it holds the bot token
    }
  })();
}
