import { buildApp, providerFactory } from './app.js';
import { createAgent, digest } from './agent.js';
import { loadConfig } from './config.js';
import { postMemo } from './memo.js';
import { createPaymentServer } from './payments.js';
import { MemoryStore, PgStore } from './store.js';
import { startTelegram } from './telegram.js';

const cfg = loadConfig();
const store = cfg.databaseUrl ? await PgStore.connect(cfg.databaseUrl) : new MemoryStore();
const role = process.env.ROLE ?? 'all';
const provider = providerFactory(cfg, store);

if (role !== 'worker') {
  const payments = await createPaymentServer(cfg).catch((e) => { console.error('x402 is unavailable, paid calls disabled:', (e as Error).message); return null; });
  const app = await buildApp({ cfg, store, payments, provider });
  await app.listen({ port: cfg.port, host: cfg.host });
  console.log(`Fillable on ${cfg.publicUrl} | data: ${cfg.dataMode} | paid: ${payments ? cfg.network : 'off'}`);
}
if (role !== 'api') {
  const agent = createAgent(store, provider, cfg.watchlist);
  const every = (min: number, job: () => Promise<unknown>) => {
    let busy = false;
    const run = async () => { if (busy) return; busy = true; try { await job(); } catch (e) { console.error('job failed:', (e as Error).message); } finally { busy = false; } };
    void run();
    setInterval(run, min * 60000);
  };
  every(cfg.agentIntervalMin, () => agent.snapshot());
  every(15, () => agent.grade());
  every(15, () => agent.watches());
  every(60, async () => {
    await store.cachePurge(false);
    const day = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const d = digest(day, await store.snapshots(5000));
    if (cfg.memoSecret && d.count && (await store.take(`memo:${day}`, 1, 1))) console.log('memo', day, await postMemo(cfg.rpcUrl, cfg.memoSecret, `fillable:${day}:${d.sha256}`));
  });
  if (cfg.telegramToken) startTelegram(cfg.telegramToken, store, provider, cfg.dataMode === 'synthetic');
  console.log(`Agent worker running, watching ${cfg.watchlist.length} tokens.`);
}
