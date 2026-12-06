# Fillable

**How many real dollars can get out?** Paste a Solana token and get a signed receipt with five measurements of the exit. People use it in the browser; agents pay per call with x402 (USDC on Solana).

Built for the Long Tail CoinGecko API Hackathon (Analytics track). Data by Coingecko API.

**Live app: https://fillable.space** (x402 payments in USDC on Solana mainnet) · Contact: hello@fillable.space

**[Watch the 2-minute demo](https://x.com/ClearMetaX/status/2129392301999083903)** ([file](docs/demo/fillable-demo.mp4)) (captured CoinGecko and Jupiter responses replayed in the interface; no audio).

## Data modes

| Mode | How | What measures |
|---|---|---|
| Paid CoinGecko key | `COINGECKO_API_KEY` | all lines (Outside Money also needs Helius) |
| Demo CoinGecko key | `COINGECKO_API_KEY` (auto-detected) | Doorway, Both Legs; Fillable High from the top pool's latest 300 trades |
| Keyless preview | `DATA_SOURCE=public` (default in `.env.example`) | the same, via the public GeckoTerminal API; slower, never sold on mainnet |
| Sample | `DATA_SOURCE=sample` | all lines on synthetic data |

| | |
|---|---|
| ![Landing page](docs/screenshots/home.png) | ![Receipt and dossier](docs/screenshots/receipt.png) |
| ![Radar](docs/screenshots/radar.png) | ![Tokenized stock exits](docs/screenshots/stocks.png) |
| ![Bag check](docs/screenshots/bag.png) | ![Agent access](docs/screenshots/agents.png) |

<img src="docs/screenshots/mobile.png" width="240" alt="Landing page on a phone">

Screenshots show CoinGecko and Jupiter responses captured on 5 December 2026 and replayed in the interface. Token logos are omitted. Data by [Coingecko API](https://www.coingecko.com/en/api).

## Tokenized assets, profit and liquidity (added 5 Dec)

| View | CoinGecko endpoints |
|---|---|
| Stocks: every Solana version of a stock, fund or metal, with what selling $1k and $25k returns | `/rwas/markets`, `/rwas/{id}/tickers`, `/coins/list?include_platform=true`, `/onchain/networks/solana/tokens/multi/{addresses}` |
| Bag Check: paper profit against profit left after selling | `/onchain/wallets/{address}/pnl` |
| Token page: liquidity added and removed over up to 7 days, with the mover's holding share (PumpSwap and Meteora DAMM v2 only) | `/onchain/networks/solana/pools/{pool}/liquidity_events`, `/onchain/networks/solana/tokens/{mint}/top_holders` |
| Radar: pools under 48h old with $50k+ liquidity | `/onchain/pools/megafilter` |

All need an Analyst plan or higher. Routes: `GET /v1/stocks`, `GET /v1/stocks/{id}`. Remote MCP tools: `stock_list`, `stock_exits`.
Limits: wrappers are found from the first page of an asset's tickers, so some may be missing; swap quotes do not cover request-for-quote or mint/redeem paths; profit is CoinGecko's reading of DEX trades.

## The five lines

| Line | Question | Quick $0.02 | Full $0.15 |
|---|---|:-:|:-:|
| Doorway | What would your position fetch if sold now? | yes | yes |
| Both Legs | How much of the move was the token, and how much the quote asset? | yes | yes |
| Fillable High | After a call, how much actually sold near the top? | | yes |
| Outside Money | How much buying comes from new, unlinked wallets? | | yes |
| Leak Meter | Was buying unusual before the headline? | | yes |

Every line is deterministic, shows its coverage, and says "unmeasured" when the data is not good enough. There is no blended score. Paid calls settle only when enough was measured (quick: Doorway; full: at least three lines including Doorway). A 24h watch with a signed webhook costs $0.75.

The agent records one public claim per snapshot ($1,000 exit under 90% means price at least 20% lower in 24h) and grades it against the same outcome across all snapshots, misses included.

## Run it (Windows, Docker Desktop)

```powershell
cd D:\fillable
.\start.bat
```

The first run creates `.env` with fresh local secrets, builds the image, starts Postgres, the API and the worker, and opens http://localhost:8787. `stop.bat` stops it.

## Go live

Edit `.env`, then run `start.bat` again.

| Variable | Gives you | Notes |
|---|---|---|
| `COINGECKO_API_KEY` | live market data | Token trades need Analyst or higher |
| `JUPITER_API_KEY` | Doorway sell quotes | |
| `HELIUS_API_KEY` | funder checks for Outside Money | Wallet API needs a paid Helius plan |
| `AGENT_WATCHLIST` | hourly public claims | up to 20 mints |
| `PRIVY_APP_ID`, `PRIVY_VERIFICATION_KEY` | Google, wallet and email sign-in | enable Google in the Privy dashboard and add your origin |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | human check on free calls | required if public with anonymous free use |
| `CLOUDFLARE_TUNNEL_TOKEN` | public URL | point the tunnel hostname at `http://api:8787`; set `PUBLIC_DEPLOYMENT`, `TRUST_CLOUDFLARE`, `PUBLIC_URL` |
| `X402_PAY_TO` | paid calls (devnet by default) | use an address whose key you hold, with an existing USDC token account |
| `TELEGRAM_BOT_TOKEN` | `/doorway <mint>` bot | |
| `SOLANA_MEMO_SECRET` | daily claim hash posted on Solana | low-balance wallet of your own |

To pay a real devnet receipt: fund both addresses in `devnet-wallets.json` with devnet USDC at https://faucet.circle.com, set `X402_PAY_TO` to the receiver, then run `npx tsx scripts/devnet-pay.ts devnet-wallets.json <mint>` (set `$env:TIER="full"` first to buy the five-line receipt).

With the key in `.env`, `probe.bat` reports what your plan actually returns and writes `probe-report.txt` (no key in it). `purge.bat` deletes cached CoinGecko data.

## How the CoinGecko API is used

| Endpoint | Used for |
|---|---|
| `/onchain/networks/solana/tokens/{mint}` and `/pools` | token and top pool |
| `/onchain/networks/solana/tokens/{mint}/trades` (cursor paged) | Fillable High, Outside Money, Leak Meter |
| `/onchain/networks/solana/wallets/{wallet}/trades?token=` | Outside Money: had each large buyer traded the token in the previous 29 days (Analyst) |
| `/onchain/networks/solana/pools/{pool}/ohlcv/{timeframe}` | Both Legs (USD and quote-token prices); Leak Meter volume fallback when trades do not reach back far enough |
| `/news?coin_id=` | headline times for the Leak Meter; dossier headline list |
| `/onchain/search/pools?network=solana` | token search by name or symbol |
| `/onchain/wallets/{address}/balances?networks=solana` | Bag Check holdings (Analyst) |
| `/onchain/networks/solana/new_pools`, `/pools?sort=h24_volume_usd_desc` | Radar "Just launched" and "Most traded" |
| `/onchain/networks/solana/tokens/multi/{addresses}` | Watch list, one request for all tokens |
| `/coins/{id}/tickers?depth=true` | dossier: listed markets and 2% sell depth |
| `/onchain/networks/solana/trending_pools` | Exit Radar token list |
| `/onchain/networks/solana/tokens/{mint}/info` | dossier: image, holder count, top-10 share, GT score, mint and freeze authority |
| `/onchain/networks/solana/tokens/{mint}/holders_chart` | dossier: 7-day holder change (Analyst) |

The key is sent only in a request header. Responses are cached encrypted (AES-256-GCM) for at most 24 hours. Paid receipts return derived measurements only. The free research pages (search, radar, token dossier) also display some CoinGecko data to people, with attribution: names, images, market figures, 7 days of hourly price and volume, and headline links. Confirm in writing that your CoinGecko plan allows that before running this publicly.

## Research views (free)

- **Search**: type a name or symbol instead of pasting a mint.
- **Watch**: up to 10 tokens kept in your browser, re-quoted every five minutes, marked when the exit slips two points.
- **Exit ceiling**: the dossier states the largest sale that still keeps 95%.
- **Your receipts**: signed-in receipts (free or paid) are saved to the account, up to the newest 200, and `GET /v1/receipts` returns them. The browser also keeps its last 30, so a reload loses nothing when signed out. Each can be reopened, copied or saved as signed JSON.
- **Share links**: `/#receipt/<mint>` opens a token directly.
- **Bag Check**: paste a wallet address; its 12 largest holdings each get a live sell quote, shown against their marked value.
- **Exit Radar**: trending, just-launched or most-traded Solana tokens ranked by what a $1,000 sale returns through Jupiter right now.
- **Token dossier**: market and holder context, exit curve at $100 / $1k / $10k / $50k, 7-day chart with headline markers. Click the chart or a headline to set the receipt's call time.

They are cached, rate limited and capped by `MARKET_VIEWS_PER_DAY` (default 600).

## How Solana is used

- The measurements are over Solana pools, swaps and wallets.
- Doorway quotes real sell routes to USDC through Jupiter.
- Outside Money can also trace first-funder links between buyer wallets (optional Helius key; CoinGecko wallet transfers do not cover Solana).
- Agents pay per call with x402 in USDC on Solana.
- Optionally, each day's claim digest is written on chain as a memo.

## Agents

REST: `POST /v1/receipt/quick`, `/v1/receipt/full`, `/v1/watch`; `GET`/`POST /v1/receipts` (signed in), `POST /v1/bag`, `POST /v1/board`, `GET /v1/usage`, `GET /v1/search?q=`, `/v1/radar`, `/v1/token/{mint}`, `/v1/scorecard`, `/openapi.json`.

Free remote MCP at `/mcp` (pricing, scorecard, search_tokens, exit_radar, exit_board, bag_check, token_dossier, quick_receipt).

Paying local MCP, which keeps your key on your machine under a daily cap. It runs outside Docker, so install once (Node 22+):

```powershell
cd D:\fillable
npm ci
```

```json
{
  "mcpServers": {
    "fillable": {
      "command": "cmd",
      "args": ["/c", "npm", "--prefix", "D:\\fillable", "run", "--silent", "mcp"],
      "env": {
        "FILLABLE_URL": "http://localhost:8787",
        "FILLABLE_PAYER_SECRET": "<base58 key of your own low-balance wallet>",
        "FILLABLE_DAILY_CAP_USD": "1",
        "X402_NETWORK": "devnet"
      }
    }
  }
}
```

TypeScript client: `src/sdk/client.ts`.

## Development

```powershell
npm ci
npm ci --prefix web
npm run typecheck
npm test
```

Layout: `src/engine` (pure measurements), `src/providers` (live and synthetic data), `src/server` (API, payments, agent), `src/mcp`, `web` (React), `tests`.

## Status and limitations

Verified on 5 December 2026: the test suite (54 tests as of 6 December), type checks, builds, and the Docker Compose stack via `start.bat` on Windows with a CoinGecko Analyst key. Against live data: Bag Check, all three Radar lists, Watch, share links, the exit ceiling, token search, the token dossier including pools and exchange depth, a full receipt, and the remote MCP `bag_check`, `exit_board`, `exit_radar` and `search_tokens` tools. Quick and full x402 receipts have settled in devnet USDC through the PayAI facilitator (SDK client). The live site bills on mainnet, where a 0.02 USDC quick receipt paid from a browser has settled ([transaction](https://solscan.io/tx/H4TshDsMeNNDvfHQW8DvDWEEqbuV8b4YNnLfxc77rW8Y3Y7v1T3pBoLA1qK94szJLsiJT5bKpf2dcQhGvBarT8L)).

Checked on the live site (6 December 2026): the Cloudflare Tunnel, the Turnstile human check, Google sign-in through Privy, a free quick receipt on live data, and all seven views at phone width.

Receipts saved under a signed-in account, reopening them after a reload, and the signed JSON download also work on the live site.

**Not yet verified:** Helius, Telegram and the Solana memo.

- Mainnet billing is locked until CoinGecko confirms paid agent use in writing (`COINGECKO_PAID_USE_CONFIRMED`).
- Both Legs splits token against quote asset only; there is no underlying share price source.
- Very busy tokens can exceed the trade page cap (`MAX_TRADE_PAGES`), leaving older-call lines unmeasured.
- Browser payment works with Wallet Standard wallets (Phantom, Solflare and others), after free receipts run out.
- The web dependency tree (through Privy) has `npm audit` advisories; the server's production dependencies had none at build time.

Measurements, not financial advice. Nothing here accuses any person or wallet.
