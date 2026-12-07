// Shared helpers: config, fetch with timeout, tiny TTL cache, formatting.

export const config = {
  port: Number(process.env.PORT || 4173),
  coingeckoApiKey: process.env.COINGECKO_API_KEY || "",
  coingeckoKeyType: (process.env.COINGECKO_KEY_TYPE || "").toLowerCase(), // "pro" | "demo" | ""
  coingeckoApiBase: process.env.COINGECKO_API_BASE || "",
  solanaRpcUrl: process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com",
  megafilterEnabled:
    String(process.env.ENABLE_MEGAFILTER || "false").toLowerCase() === "true",
};

export function nowIso() {
  return new Date().toISOString();
}

const cache = new Map(); // key -> { at, value }
export function cacheGet(key, ttlMs) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  return undefined;
}
export function cacheSet(key, value) {
  cache.set(key, { at: Date.now(), value });
  return value;
}

export async function fetchJson(url, { headers = {}, timeoutMs = 15000, method = "GET", body } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method,
      headers: { accept: "application/json", ...headers },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* non-JSON body */
    }
    return { ok: res.ok, status: res.status, json, url };
  } finally {
    clearTimeout(timer);
  }
}

export function fmtUsd(n, digits = 2) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return "n/a";
  const v = Number(n);
  if (v !== 0 && Math.abs(v) < 0.01) return "$" + v.toExponential(2);
  return (
    "$" +
    v.toLocaleString("en-US", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    })
  );
}

export function fmtPct(n, digits = 2) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return "n/a";
  const v = Number(n);
  return (v > 0 ? "+" : "") + v.toFixed(digits) + "%";
}

export function fmtNum(n) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return "n/a";
  return Number(n).toLocaleString("en-US");
}

// Base58 encode (for Solana pubkeys decoded from account bytes).
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function base58Encode(bytes) {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  const digits = [0];
  for (let i = zeros; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let out = "1".repeat(zeros);
  for (let i = digits.length - 1; i >= 0; i--) out += B58[digits[i]];
  return out;
}
