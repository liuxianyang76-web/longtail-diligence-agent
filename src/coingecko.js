// CoinGecko REST client.
//
// Works WITHOUT a key against the public API (low rate limits). With
// COINGECKO_API_KEY set it prefers the Pro base URL + x-cg-pro-api-key header
// (Analyst keys are Pro keys) and falls back to the public base with the demo
// header if the Pro route rejects the key. Every call returns the exact
// endpoint path it used so the memo can cite its source.

import { config, fetchJson, cacheGet, cacheSet, nowIso } from "./util.js";

const PUBLIC_BASE = "https://api.coingecko.com/api/v3";
const PRO_BASE = "https://pro-api.coingecko.com/api/v3";

let resolvedMode = null; // "pro" | "demo" | "public"

function candidateModes() {
  if (config.coingeckoApiBase) return ["custom"];
  if (!config.coingeckoApiKey) return ["public"];
  if (config.coingeckoKeyType === "demo") return ["demo", "public"];
  if (config.coingeckoKeyType === "pro") return ["pro", "demo", "public"];
  return ["pro", "demo", "public"];
}

function modeRequest(mode, path) {
  switch (mode) {
    case "custom":
      return {
        url: `${config.coingeckoApiBase}${path}`,
        headers: config.coingeckoApiKey
          ? { "x-cg-pro-api-key": config.coingeckoApiKey }
          : {},
      };
    case "pro":
      return {
        url: `${PRO_BASE}${path}`,
        headers: { "x-cg-pro-api-key": config.coingeckoApiKey },
      };
    case "demo":
      return {
        url: `${PUBLIC_BASE}${path}`,
        headers: { "x-cg-demo-api-key": config.coingeckoApiKey },
      };
    default:
      return { url: `${PUBLIC_BASE}${path}`, headers: {} };
  }
}

export async function cgGet(path, { ttlMs = 60_000 } = {}) {
  const cacheKey = `cg:${path}`;
  const cached = cacheGet(cacheKey, ttlMs);
  if (cached) return cached;

  const modes = resolvedMode ? [resolvedMode] : candidateModes();
  let lastError = null;
  for (const mode of modes) {
    const { url, headers } = modeRequest(mode, path);
    // One retry after a short backoff on 429 (public-tier rate limits).
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetchJson(url, { headers });
        if (res.ok) {
          resolvedMode = mode;
          return cacheSet(cacheKey, {
            ok: true,
            data: res.json,
            source: `CoinGecko GET ${path}`,
            fetchedAt: nowIso(),
          });
        }
        lastError = { status: res.status, path };
        if (res.status === 429 && attempt === 0) {
          await new Promise((r) => setTimeout(r, 4000));
          continue;
        }
        // 404 is a definitive answer for this resource; do not retry other modes.
        if (res.status === 404) return { ok: false, error: lastError, source: `CoinGecko GET ${path}`, fetchedAt: nowIso() };
        break;
      } catch (err) {
        lastError = { status: 0, path, message: String(err && err.message ? err.message : err) };
        break;
      }
    }
  }
  return {
    ok: false,
    error: lastError || { status: 0, path },
    source: `CoinGecko GET ${path}`,
    fetchedAt: nowIso(),
  };
}

// Resolve a token by contract/mint address on a platform (we use "solana").
export function tokenByContract(address) {
  return cgGet(`/coins/solana/contract/${address}`);
}

// Price history via the contract-address market_chart endpoint.
export function marketChartByContract(address, days = 30) {
  return cgGet(
    `/coins/solana/contract/${address}/market_chart?vs_currency=usd&days=${days}`,
    { ttlMs: 300_000 }
  );
}

// Top markets in a CoinGecko category (for the comparables section).
export function categoryMarkets(categoryId) {
  return cgGet(
    `/coins/markets?vs_currency=usd&category=${encodeURIComponent(
      categoryId
    )}&order=market_cap_desc&per_page=6&page=1&price_change_percentage=24h`,
    { ttlMs: 300_000 }
  );
}

// Analyst-only onchain megafilter (Solana). Gated by the caller.
export function megafilterSolana() {
  return cgGet(
    `/onchain/networks/solana/megafilter?vs_currency=usd&order=h24_volume_usd_desc&per_page=20&page=1`,
    { ttlMs: 300_000 }
  );
}

export function coingeckoStatus() {
  return {
    keyConfigured: Boolean(config.coingeckoApiKey),
    mode: resolvedMode || (config.coingeckoApiKey ? "key (unresolved)" : "public (no key)"),
  };
}
