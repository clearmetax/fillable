// Deletes every cached provider response. Run this when your data access ends.
import { loadConfig } from '../src/server/config.js';
import { PgStore } from '../src/server/store.js';
const cfg = loadConfig();
if (!cfg.databaseUrl) throw new Error('DATABASE_URL is not set; the in-memory cache ends with the process.');
const store = await PgStore.connect(cfg.databaseUrl);
console.log(`Purged ${await store.cachePurge(true)} cached responses.`);
await store.close();
