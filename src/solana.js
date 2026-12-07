// Solana JSON-RPC client (public mainnet-beta by default; SOLANA_RPC_URL to override).
// Reads mint authority / freeze authority / supply straight from the mint
// account bytes, and holder concentration from getTokenLargestAccounts.
// All arithmetic on raw amounts uses BigInt so high-supply mints stay exact.

import { config, fetchJson, base58Encode, nowIso } from "./util.js";

// Endpoint chain: the configured RPC first, then well-known public fallbacks.
// The official public RPC (api.mainnet-beta) throttles datacenter IPs hard,
// so transport failures fall through to the next endpoint. A JSON-RPC error
// response (e.g. invalid params) is definitive and does NOT fall through.
function rpcEndpoints() {
  const chain = [
    config.solanaRpcUrl,
    "https://solana-rpc.publicnode.com",
    "https://api.mainnet-beta.solana.com",
  ];
  return [...new Set(chain.filter(Boolean))];
}

let rpcId = 1;
async function rpc(method, params) {
  let lastFailure = null;
  for (const endpoint of rpcEndpoints()) {
    let res;
    try {
      res = await fetchJson(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: { jsonrpc: "2.0", id: rpcId++, method, params },
        timeoutMs: 15000,
      });
    } catch (err) {
      lastFailure = {
        ok: false,
        error: { message: String(err && err.message ? err.message : err) },
        source: `Solana RPC ${method} @ ${endpoint}`,
        fetchedAt: nowIso(),
      };
      continue;
    }
    if (res.json && res.json.error) {
      const msg = String((res.json.error && res.json.error.message) || "");
      if (/too many requests|rate.?limit|429|timeout|request blocked/i.test(msg)) {
        // Rate-limit style errors are endpoint-specific: fall through.
        lastFailure = {
          ok: false,
          error: res.json.error,
          source: `Solana RPC ${method} @ ${endpoint}`,
          fetchedAt: nowIso(),
        };
        continue;
      }
      return {
        ok: false,
        error: res.json.error,
        source: `Solana RPC ${method} @ ${endpoint}`,
        fetchedAt: nowIso(),
      };
    }
    if (!res.ok || !res.json) {
      lastFailure = {
        ok: false,
        error: { status: res.status },
        source: `Solana RPC ${method} @ ${endpoint}`,
        fetchedAt: nowIso(),
      };
      continue;
    }
    return {
      ok: true,
      data: res.json.result,
      source: `Solana RPC ${method} @ ${endpoint}`,
      fetchedAt: nowIso(),
    };
  }
  return lastFailure;
}

// SPL Token mint account layout (82 bytes):
//   0..4   mint_authority COption tag (u32 LE; 0 = None, 1 = Some)
//   4..36  mint authority pubkey (if Some)
//   36..44 supply (u64 LE, raw)
//   44     decimals (u8)
//   45     is_initialized (bool)
//   46..50 freeze_authority COption tag (u32 LE)
//   50..82 freeze authority pubkey (if Some)
export async function getMintInfo(mintAddress) {
  const res = await rpc("getAccountInfo", [
    mintAddress,
    { encoding: "base64", commitment: "confirmed" },
  ]);
  if (!res.ok) return res;
  const value = res.data && res.data.value;
  if (!value) {
    return {
      ok: false,
      error: { message: "Account not found on Solana mainnet" },
      source: res.source,
      fetchedAt: res.fetchedAt,
    };
  }
  const raw = Buffer.from(value.data[0], "base64");
  if (raw.length < 82) {
    return {
      ok: false,
      error: { message: `Account is ${raw.length} bytes; not a standard SPL mint (82)` },
      source: res.source,
      fetchedAt: res.fetchedAt,
    };
  }
  const mintAuthTag = raw.readUInt32LE(0);
  const freezeAuthTag = raw.readUInt32LE(46);
  const supplyRaw = raw.readBigUInt64LE(36);
  const decimals = raw[44];
  return {
    ok: true,
    data: {
      owner: value.owner,
      isToken2022: value.owner === "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
      mintAuthority:
        mintAuthTag === 1 ? base58Encode(raw.subarray(4, 36)) : null,
      freezeAuthority:
        freezeAuthTag === 1 ? base58Encode(raw.subarray(50, 82)) : null,
      supplyRaw: supplyRaw.toString(),
      supplyUi: Number(supplyRaw) / 10 ** decimals,
      decimals,
    },
    source: res.source,
    fetchedAt: res.fetchedAt,
  };
}

export async function getLargestAccounts(mintAddress) {
  // getTokenLargestAccounts is the most-restricted method on free public RPC:
  // some endpoints block it outright, the official one rate-limits it per
  // method. Patient retries with backoff get through the official limiter;
  // a keyed RPC (SOLANA_RPC_URL) removes the problem entirely.
  let res = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    res = await rpc("getTokenLargestAccounts", [
      mintAddress,
      { commitment: "confirmed" },
    ]);
    if (res.ok) break;
    if (attempt < 2) await new Promise((r) => setTimeout(r, 5000 * (attempt + 1)));
  }
  if (!res.ok) return res;
  const list = (res.data && res.data.value) || [];
  return {
    ok: true,
    data: list.map((a) => ({
      address: a.address,
      amountRaw: a.amount,
      uiAmount: a.uiAmount,
    })),
    source: res.source,
    fetchedAt: res.fetchedAt,
  };
}

// Share of raw supply held by the top N largest accounts, in percent (2dp).
export function concentrationPct(largest, supplyRaw, n) {
  if (!largest || !largest.length || !supplyRaw) return null;
  const supply = BigInt(supplyRaw);
  if (supply === 0n) return null;
  let sum = 0n;
  for (const a of largest.slice(0, n)) sum += BigInt(a.amountRaw);
  const hundredths = (sum * 10000n) / supply;
  return Number(hundredths) / 100;
}
