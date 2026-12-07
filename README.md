# Long-Tail Due Diligence Agent

Paste any Solana token mint address and get a **sourced due-diligence memo** —
plus a **new-pool risk brief** covering the newest Solana pools.

Every figure in the memo names the exact API it came from and when it was
fetched. If a data source fails, the memo says so in that section instead of
guessing. Built for the Superteam × CoinGecko "Long Tail" Hackathon,
**AI Agents** track.

> Built during the hackathon (from 1 Dec 2026). This repository is the whole
> project; there is no earlier version.

## Screenshots

Captured from the live app running locally (keyless, public data only):

**1. Memo — established asset (USDC): verdict Low, with the retained mint/freeze
authorities shown as contextualised flags instead of scored risks.**

![Memo for USDC — verdict banner, overview and market sections with per-figure sources](docs/screenshot-memo-usdc.png)

**2. Memo — fresh long-tail token (a minutes-old pump.fun launch): verdict
High; CoinGecko reports HTTP 404 (unlisted) and the memo says so instead of
inventing market data.**

![Memo for a fresh long-tail token — High verdict, explicit CoinGecko 404, on-chain authority read](docs/screenshot-memo-longtail.png)

**3. New-pool risk brief: the 20 newest Solana pools with rule-based risk
readouts.**

![New-pool risk brief table](docs/screenshot-brief.png)

## Features — with honest status

| Feature | Status |
|---|---|
| Memo: overview (identity, description, links) via CoinGecko by-contract resolution | ✅ Works (verified live) |
| Memo: market & liquidity (price, market cap, FDV, volume, 24h/7d/30d changes, ATH) | ✅ Works |
| Memo: 30-day price history (CoinGecko `market_chart`; GeckoTerminal pool-OHLCV fallback for unlisted tokens) | ✅ Works |
| Memo: pool structure (pool count, total reserve, top pool by 24h volume, pool age) via GeckoTerminal | ✅ Works |
| Memo: authority & supply (mint/freeze authority, supply, decimals, SPL vs Token-2022) via Solana RPC | ✅ Works |
| Memo: category comparables via CoinGecko category markets | ✅ Works (best-effort; reports failure if the category slug has no CoinGecko market page) |
| Risk flags + rule-based verdict (Low / Elevated / High) with printed basis | ✅ Works |
| Establishment profile: retained authorities on established assets (CoinGecko-listed, market cap ≥ $1B) shown as **contextualised** flags — full holder address, observable scale signals, by-design pattern — instead of blanket high severity | ✅ Works (see "Verdict nuance" below) |
| New-pool risk brief: 20 newest Solana pools with age / liquidity / volume / buy-sell balance / rule-based risk readout | ✅ Works |
| **Holder concentration** (top 1 / 10 / 20 share via `getTokenLargestAccounts`) | ⚠️ **Implemented end-to-end but currently blocked by infrastructure:** every keyless public RPC reachable from our test network refuses or throttles this method, so the memo reports the failure explicitly instead of a number. Fix is configuration, not code: set `SOLANA_RPC_URL` to any keyed endpoint (a free Helius or QuickNode tier suffices). |
| Megafilter section on the brief (CoinGecko Analyst-only `/onchain/networks/solana/megafilter`) | 🔌 Wired and gated: renders with `COINGECKO_API_KEY` set + `ENABLE_MEGAFILTER=true`; without a key the brief shows an explanatory note. Not yet exercised against a real Analyst key. |

The agent only reads. It never holds keys, signs, or moves funds.

## Verdict nuance (established assets)

A retained mint authority is not the same fact on every token. On an unknown,
unlisted token it means an anonymous holder can inflate supply unnoticed —
the memo scores it **high**. On an established asset it is a common by-design
pattern: regulated stablecoins keep mint authority for issuance/redemption
and freeze authority for compliance freezes.

So the memo computes an **establishment profile** from observable data only —
CoinGecko listing presence, market cap, market-cap rank, genesis date. Tier
`"established"` requires a CoinGecko listing **and** market cap ≥ $1B. On
such an asset, retained authorities are emitted as **context** flags: the
holder address is shown in full, the message states what the authority can
do and cites the scale signals, and the verdict's basis line discloses the
contextualised flags explicitly. Nothing is hidden and no claim is made
about any issuer's trustworthiness — the tier is arithmetic on public
figures, not an endorsement. On every other tier, the original scoring
applies unchanged. (Worked example: USDC — $68.8B market cap, CoinGecko
rank #4, both authorities retained by its issuer — verdict Low with two
contextualised flags, vs. High under the naive rule.)

## Run it (one command)

Requirements: Node.js ≥ 20. **No dependencies to install.**

```bash
npm start
# → http://localhost:4173
```

Open the page, paste a Solana mint address (or click an example), and read
the memo. The new-pool brief is the second tab.

Deep links land directly on live output — handy for a first look:

- `http://localhost:4173/?address=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` — memo for USDC
- `http://localhost:4173/?tab=brief` — new-pool risk brief

Self-test against live APIs (builds memos for USDC, dogwifhat and a long-tail
token, plus the brief; writes JSON outputs to `test/`):

```bash
SELFTEST_LONGTAIL=<a-long-tail-mint-address> npm test
```

## Configuration

All configuration is via environment variables (see `.env.example` — never
commit a real key):

| Variable | Purpose |
|---|---|
| `COINGECKO_API_KEY` | CoinGecko API key. The app is fully functional **without** it (public endpoints); a key raises rate limits and unlocks the megafilter section. Used server-side only, never exposed to the browser, never committed. |
| `COINGECKO_KEY_TYPE` | `pro` or `demo` (default: auto-detect, pro first). |
| `COINGECKO_API_BASE` | Optional custom CoinGecko base URL override. |
| `SOLANA_RPC_URL` | Solana RPC endpoint (default: public mainnet-beta, with a public fallback chain). A keyed endpoint makes holder-concentration reads reliable — see the status table. |
| `ENABLE_MEGAFILTER` | `true` to enable the Analyst-only megafilter section on the brief page (requires the key). |
| `PORT` | Server port (default 4173). |

## HTTP API

| Endpoint | Returns |
|---|---|
| `GET /` | Web UI (memo + brief tabs) |
| `GET /api/memo?address=<solana-mint>` | The full memo as JSON — every figure with `{ value, source, fetchedAt }`, risk flags, establishment profile, verdict |
| `GET /api/brief` | The new-pool risk brief as JSON (20 newest pools + megafilter section/note) |
| `GET /api/health` | Liveness + CoinGecko key/mode status |

## Architecture

```
                 ┌──────────────────── sources ────────────────────┐
                 │ CoinGecko REST      GeckoTerminal     Solana RPC │
                 │ (identity, market,  (onchain pools,   (mint acct,│
                 │  history, category,  new pools, OHLCV) largest   │
                 │  megafilter)                         accounts)  │
                 └──────┬──────────────────┬──────────────────┬──────┘
                        │  every response normalised to
                        │  { ok, data, source, fetchedAt } or an
                        │  explicit error — never an invented number
                 ┌──────▼──────────────────▼──────────────────▼──────┐
                 │ src/memo.js    memo builder: sections → risk    │
                 │                flags → establishment profile →  │
                 │                rule-based verdict               │
                 │ src/brief.js   new-pool brief (+ megafilter)    │
                 └──────┬──────────────────────────────────────────┘
                        │ memo / brief objects (JSON)
                 ┌──────▼──────────────────────────────────────────┐
                 │ src/server.js  /api/memo  /api/brief  /api/health│
                 │ public/        vanilla-JS UI rendering figures  │
                 │                with their source lines          │
                 └─────────────────────────────────────────────────┘
```

```
src/server.js        HTTP server + JSON APIs
src/coingecko.js     CoinGecko REST client (key-aware, 429 backoff, source-citing)
src/geckoterminal.js GeckoTerminal public onchain client
src/solana.js        Solana RPC client (mint decoder, endpoint fallback chain)
src/memo.js          Memo builder: sections, establishment profile, risk flags, verdict
src/brief.js         New-pool risk brief builder (+ megafilter section)
src/util.js          Config, fetch, in-memory cache
public/              Web UI (vanilla JS; renders figures with their sources)
test/selftest.js     Live end-to-end self-test (3 tokens + brief)
BUILD-LOG.md         Build history and live self-test results
```

## How CoinGecko API is used

CoinGecko data is the market backbone of every memo:

- `GET /coins/solana/contract/{mint}` — token identity, description, links,
  categories, price, market cap, FDV, 24h volume, 24h/7d/30d price changes,
  ATH, market-cap rank, genesis date (the establishment profile is computed
  from this response).
- `GET /coins/solana/contract/{mint}/market_chart?vs_currency=usd&days=30` —
  30-day price history (change %, high/low).
- `GET /coins/markets?category=…` — category comparables (best-effort).
- `GET /onchain/networks/solana/megafilter` — **Analyst-only**; powers the
  megafilter section of the brief page when a key is configured and
  `ENABLE_MEGAFILTER=true`.
- GeckoTerminal (CoinGecko's onchain API, public tier) —
  `/networks/solana/tokens/{mint}/info` and `…/pools` for onchain price,
  reserves and pool structure; `/networks/solana/new_pools` for the brief;
  pool OHLCV as the price-history fallback for tokens CoinGecko hasn't listed.

Data is attributed wherever it is shown: every figure renders with its source
endpoint, and the footer credits CoinGecko and GeckoTerminal.

## How Solana is used

Solana onchain data is read directly from mainnet via JSON-RPC — this is the
part no market API can tell you:

- `getAccountInfo` on the mint account, decoded byte-by-byte: **mint
  authority** (can supply be inflated?), **freeze authority** (can your
  account be frozen?), total supply, decimals, token program (SPL vs
  Token-2022).
- `getTokenLargestAccounts` — top-holder concentration (top 1 / 10 / 20 share
  of supply, computed with BigInt arithmetic on raw amounts). See the status
  table for the keyless-RPC caveat.
- The memo's token and pool data is entirely Solana onchain data (network
  `solana` on CoinGecko/GeckoTerminal).

The agent only reads. It never holds keys, signs, or moves funds.

## Deployment

Any Node host works: set `PORT`, optionally the env vars above, and run
`npm start`. No build step, no database; caches are in-memory. (The free
tiers of the large PaaS hosts increasingly ask for a credit card at signup;
a small VPS or any host that runs a plain Node process works just as well.)
