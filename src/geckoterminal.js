// GeckoTerminal public onchain API client (CoinGecko's onchain data product).
// No key required. Docs: https://www.geckoterminal.com/dex-api

import { fetchJson, cacheGet, cacheSet, nowIso } from "./util.js";

const GT_BASE = "https://api.geckoterminal.com/api/v2";

async function gtGet(path, { ttlMs = 60_000 } = {}) {
  const cacheKey = `gt:${path}`;
  const cached = cacheGet(cacheKey, ttlMs);
  if (cached) return cached;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetchJson(`${GT_BASE}${path}`);
      if (res.status === 429 && attempt === 0) {
        await new Promise((r) => setTimeout(r, 4000));
        continue;
      }
      if (res.ok) {
        return cacheSet(cacheKey, {
          ok: true,
          data: res.json,
          source: `GeckoTerminal GET ${path}`,
          fetchedAt: nowIso(),
        });
      }
      return {
        ok: false,
        error: { status: res.status, path },
        source: `GeckoTerminal GET ${path}`,
        fetchedAt: nowIso(),
      };
    } catch (err) {
      return {
        ok: false,
        error: { status: 0, path, message: String(err && err.message ? err.message : err) },
        source: `GeckoTerminal GET ${path}`,
        fetchedAt: nowIso(),
      };
    }
  }
}

export function gtTokenInfo(address) {
  return gtGet(`/networks/solana/tokens/${address}/info`);
}

export function gtTokenPools(address) {
  return gtGet(`/networks/solana/tokens/${address}/pools?page=1`);
}

export function gtNewPools() {
  return gtGet(`/networks/solana/new_pools?page=1`, { ttlMs: 120_000 });
}

export function gtPoolOhlcvDay(poolAddress, limit = 30) {
  return gtGet(
    `/networks/solana/pools/${poolAddress}/ohlcv/day?aggregate=1&limit=${limit}`,
    { ttlMs: 300_000 }
  );
}
