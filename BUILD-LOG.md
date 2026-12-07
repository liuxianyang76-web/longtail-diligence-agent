# BUILD-LOG — Long-Tail Due Diligence Agent v1

- **Built:** 2026-12-06 (Asia/Shanghai), local only. Nothing registered,
  deployed, or submitted.
- **Stack:** Node.js 24, **zero npm dependencies** (built-in `fetch` + `http`).
  Run command: `npm start` → http://localhost:4173
- **Key handling:** reads `COINGECKO_API_KEY` from env; this build was tested
  with **no key** (public CoinGecko + GeckoTerminal public + public Solana
  RPC). Key only raises limits and gates the megafilter section.

## Self-test results (live APIs, 2026-12-06 ~17:15–17:21 CST)

Command: `SELFTEST_LONGTAIL=5tQDoymJkndcU14GfbEMLHAvRrSfU1E779DWVKQ5pump npm test`
Outputs: `test/output-large-usdc.json`, `test/output-mid-wif.json`,
`test/output-longtail.json`, `test/output-brief.json`. The memo and brief were
also verified over HTTP from the running server (`/`, `/api/memo`, `/api/brief`).

| Token | Resolved as | Price / MCap (CoinGecko) | Mint auth | Freeze auth | Verdict |
|---|---|---|---|---|---|
| USDC `EPjFWdd5…TDt1v` (large) | USDC | $0.9996 / $68.76B | **Active** — `BJE5MMbq…Nw5ruG` (Circle's real mint authority ✓) | **Active** — `7dGbd2QZ…RCrar` (Circle's real freeze authority ✓) | High* |
| dogwifhat `EKpQGSJt…zcjm` (mid) | dogwifhat (WIF) | $0.121 / $120.9M | Revoked (null) ✓ | Revoked (null) ✓ | Low |
| Lone `5tQDoymJ…pump` (obscure, picked live from the GeckoTerminal new-pool feed) | Loneliness (Lone) via GeckoTerminal; **not on CoinGecko** (stated in memo) | n/a on CoinGecko; GT pool data used | Revoked (null) | Revoked (null) | High (LIQUIDITY_THIN + POOL_VERY_NEW + NOT_ON_COINGECKO) |

\* USDC's "High" is the rule engine working as written: both authorities ARE
active (by design for a regulated stablecoin), and the memo shows the
authority addresses so a judge can see exactly why. Stablecoin nuance is a
known v2 refinement (see Remaining).

**New-pool brief:** 20 newest Solana pools, each with age / liquidity / 24h
volume / buys-vs-sells / risk level + flags (e.g. first pool "BTC RUSH / SOL"
→ High). Megafilter section renders its "requires Analyst key" note.

## What works (verified live)

- Memo pipeline end-to-end: CoinGecko by-contract resolution, market data,
  30d market_chart history, GeckoTerminal token info + pools, top-pool
  selection by 24h volume, OHLCV history fallback path implemented.
- Solana RPC mint decode (authority/supply/decimals/program) — values match
  the known real-world authorities for USDC and WIF.
- RPC endpoint fallback chain (the official public RPC throttles datacenter
  IPs; chain falls through to PublicNode etc. and cites the endpoint used).
- 429 backoff/retry on CoinGecko public + GeckoTerminal clients.
- Honest-failure design: any failed source appears in the memo as an error
  with its endpoint, never as an invented number (visible in earlier test
  outputs during rate-limit storms).
- Web UI: memo tab + brief tab, figures rendered with source lines,
  CoinGecko/GeckoTerminal attribution in footer.

## Partially working

- **Holder concentration** (`getTokenLargestAccounts`): implemented end-to-end
  (BigInt share computation, top-1/10/20 + top-5 accounts) BUT the method is
  refused by every keyless public RPC reachable from this network today —
  probed 8 endpoints: api.mainnet-beta returns a per-method 429, PublicNode
  blocks the method / rate-limits, dRPC/BlockPI paywall it, Ankr/Lava/
  Omniatech/Extrnode dead or key-gated. The memo therefore reports the
  failure explicitly for now. **Unlock:** set `SOLANA_RPC_URL` to any keyed
  endpoint (a free Helius or QuickNode tier suffices) — no code change needed.

## Stubbed

- **Megafilter section** (brief page): real CoinGecko
  `/onchain/networks/solana/megafilter` call is wired, gated behind
  `COINGECKO_API_KEY` + `ENABLE_MEGAFILTER=true`. Without the key it renders
  an explanatory note. Untested with a real Analyst key (key arrives from the
  user after the 13 Dec claim deadline).

## Remaining work

1. **Analyst key integration test** — user claims the free Analyst key
   (form closes 13 Dec 07:59 Beijing), hands it over as a secret; re-run
   self-test with the key; verify megafilter output and higher rate limits.
2. **Keyed Solana RPC** — point `SOLANA_RPC_URL` at a free keyed endpoint to
   switch holder concentration on; re-run self-test.
3. **Deployment** — put the app on a public URL (Render/Fly/Railway free
   tier; `PORT` env only). Not done (task scope: local only).
4. **Demo video** — **DONE 2026-12-06** (see the demo-video update at the
   end of this log): `../demo-video.mp4`, 2:54.5, 1920×1080, with English
   voiceover, following `../demo-video-script.md` shot for shot.
5. **README screenshots/GIFs** — 2–4 shots of memo + brief for the repo.
6. **Submission copy** — Earn form fields per deep-dive §4 (project name,
   one-liner, "What role does CoinGecko API play", "How does your project use
   Solana", team X handles — the X-handle field is an open friction point).
7. **v2 refinements (optional)** — wallet scan (same checks over tokens in a
   connected wallet); scheduled daily brief generation instead of on-demand.
   (Stablecoin/established-asset nuance: **done** — see the v2 update below.)

## Update — 2026-12-06 (v2): established-asset nuance in the verdict engine

**Problem (from the v1 self-test):** USDC verdict was "High" purely because
Circle retains mint + freeze authority. True on-chain, but presented with the
same blanket severity as an anonymous long-tail token with a live mint
authority, it reads as a false positive.

**Change (`src/memo.js`, plus a `context` flag style and an establishment row
in the UI):**

- New **establishment profile** per memo, built only from observable data:
  CoinGecko listing presence, market cap, CoinGecko market-cap rank, genesis
  date (when the API returns one). Tier `"established"` = CoinGecko-listed
  **and** market cap ≥ $1B; otherwise `"listed"` or `"unlisted"`. The tier and
  its signals are printed in the memo (`establishment` field + Authority card).
- On an `"established"` asset, an active mint/freeze authority is emitted as a
  **context** flag (`MINT_AUTHORITY_RETAINED` / `FREEZE_AUTHORITY_RETAINED`):
  the holder address stays in the evidence, the message states what the
  authority can do, cites the observable scale, and notes the by-design
  pattern (regulated stablecoins keep mint authority for issuance/redemption,
  freeze authority for compliance freezes). Context flags are **not scored**
  in the verdict, and the verdict basis line discloses them explicitly.
  On any other tier the original scoring is unchanged (mint = high,
  freeze = medium). No authority is ever hidden, and no claim is made about
  any specific issuer's trustworthiness or regulatory status.

**Re-run self-test (live APIs, 2026-12-06 ~17:3x CST):**
`SELFTEST_LONGTAIL=2HgMBDzahVgtuqazzcskGxXrANinZhgpFEXiy93h1wZ7 npm test`
(fresh obscure token picked live from the GeckoTerminal new-pool feed:
"miao biao" (miao), pool minutes old at fetch time).

| Token | Tier | Authorities | Verdict | Flags |
|---|---|---|---|---|
| USDC `EPjFWdd5…TDt1v` | established (listed; mcap $68.76B; CG rank #4) | Both retained — shown as **context** flags with holder addresses | **Low** (was High in v1) | MINT_AUTHORITY_RETAINED, FREEZE_AUTHORITY_RETAINED |
| dogwifhat `EKpQGSJt…zcjm` | listed | Both revoked | Low (unchanged) | MINT_AUTHORITY_REVOKED, FREEZE_AUTHORITY_REVOKED |
| miao `2HgMBDza…1wZ7` (fresh) | unlisted | Both revoked | Elevated | LIQUIDITY_LOW (~$11.8k total reserve), POOL_VERY_NEW, NOT_ON_COINGECKO |

Brief re-generated in the same run: 20 pools, 0 errors, megafilter note as
before. Holder concentration still reports its RPC failure inside the memo
(unchanged caveat — needs `SOLANA_RPC_URL` pointed at a keyed endpoint).

## Update — 2026-12-06: demo video produced

**File:** `../demo-video.mp4` — 174.5s (2:54.5, under the 3:00 cap),
1920×1080 @ 25fps, H.264 (yuv420p, faststart), AAC 48kHz narration, ~26MB.
Verified with ffprobe + full decode pass + frame spot-checks against the
script (brief scroll, flags zoom, WIF authority card, README close).

**How it was made:** the app ran locally (`npm start`, :4173) and a headless
Chromium (Playwright, installed on this VM) drove the real flows. Shots are
full-page captures of the live app with ffmpeg crop-pan/zoom motion — no
mockups. Narration is the built-in TTS (edge-tts not used), synthesised per
shot (352 words ≈ 2:16 of speech, padded with breathing room per segment).

**Token substitution (per the script's own production note):** the script's
worked example ("miao") no longer matched — its liquidity collapsed to
$0.878 (LIQUIDITY_THIN / High) minutes after the self-test. The fresh token
was re-picked live from the brief at recording time: **Brazil Bee (Brabee),
`3hczo2ofiy8E6rmUf4FkL5rk9u8qdYGyJzEyd9fcbonk`** — memo at capture:
verdict **Elevated**, LIQUIDITY_LOW (total pool liquidity **$74,937.188**),
POOL_VERY_NEW (top pool 0.1h old), NOT_ON_COINGECKO. Shot-3 narration was
adjusted to the on-screen figure ("about seventy-five thousand dollars")
and "top pool" wording. WIF and USDC shots use the script's addresses and
matched the script's claims at capture (WIF authorities none/none; USDC
context flags with mcap $68.75B, rank #4).

**Not done / unchanged:** nothing was deployed, registered, or submitted;
the video lives only at `../demo-video.mp4` pending the user's upload.
