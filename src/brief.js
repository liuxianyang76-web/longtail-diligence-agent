// New-pool risk brief: newest Solana pools from GeckoTerminal, each with a
// simple rule-based risk readout from the fields the API returns.
// Optionally (Analyst key + ENABLE_MEGAFILTER=true) appends the CoinGecko
// onchain megafilter section.

import { gtNewPools } from "./geckoterminal.js";
import { megafilterSolana } from "./coingecko.js";
import { config, nowIso } from "./util.js";

function poolReadout(p) {
  const a = p.attributes;
  const flags = [];
  let score = 0; // higher = riskier
  const ageH = a.pool_created_at
    ? (Date.now() - new Date(a.pool_created_at).getTime()) / 3.6e6
    : null;
  const reserve = Number(a.reserve_in_usd || 0);
  const vol24 = Number(a.volume_usd?.h24 || 0);
  const txns = a.transactions?.h24 || {};
  const buys = Number(txns.buys || 0);
  const sells = Number(txns.sells || 0);
  const chg = Number(a.price_change_percentage?.h24 ?? 0);

  if (ageH !== null && ageH < 1) { flags.push("Pool < 1h old"); score += 2; }
  else if (ageH !== null && ageH < 24) { flags.push("Pool < 24h old"); score += 1; }
  if (reserve < 5_000) { flags.push(`Liquidity only $${reserve.toLocaleString("en-US")}`); score += 2; }
  else if (reserve < 25_000) { flags.push(`Thin liquidity $${reserve.toLocaleString("en-US")}`); score += 1; }
  if (buys + sells > 0 && sells > buys * 2) { flags.push(`Sell pressure: ${sells} sells vs ${buys} buys (24h)`); score += 1; }
  if (Math.abs(chg) >= 100) { flags.push(`Price ${chg.toFixed(0)}% in 24h`); score += 1; }
  if (vol24 > 0 && reserve > 0 && vol24 / reserve > 20) { flags.push("Volume dwarfs liquidity (wash/churn risk)"); score += 1; }

  return {
    poolName: a.name,
    poolAddress: a.address,
    dex: p.relationships?.dex?.data?.id ?? null,
    baseToken: p.relationships?.base_token?.data?.id?.replace("solana_", "") ?? null,
    createdAt: a.pool_created_at,
    ageHours: ageH === null ? null : Math.round(ageH * 10) / 10,
    reserveUsd: reserve,
    volume24hUsd: vol24,
    priceChange24hPct: a.price_change_percentage?.h24 ?? null,
    txns24h: { buys, sells },
    riskLevel: score >= 4 ? "High" : score >= 2 ? "Elevated" : "Low",
    flags,
  };
}

export async function buildBrief() {
  const brief = { generatedAt: nowIso(), pools: [], megafilter: null, errors: [] };
  const res = await gtNewPools();
  if (res.ok && Array.isArray(res.data.data)) {
    brief.source = res.source;
    brief.fetchedAt = res.fetchedAt;
    brief.pools = res.data.data.slice(0, 20).map(poolReadout);
  } else {
    brief.errors.push({
      section: "new_pools",
      source: res.source,
      error: res.error || "request failed",
    });
  }

  if (config.megafilterEnabled && config.coingeckoApiKey) {
    const mf = await megafilterSolana();
    if (mf.ok) {
      brief.megafilter = {
        source: mf.source,
        fetchedAt: mf.fetchedAt,
        note: "CoinGecko Analyst onchain megafilter (Solana), ordered by 24h volume.",
        rawCount: Array.isArray(mf.data?.data) ? mf.data.data.length : null,
        items: (mf.data?.data || []).slice(0, 10).map((it) => ({
          type: it.type,
          id: it.id,
          attributes: it.attributes || null,
        })),
      };
    } else {
      brief.megafilter = {
        source: mf.source,
        error: mf.error || "request failed",
        note: "Megafilter call failed; the rest of the brief is unaffected.",
      };
    }
  } else {
    brief.megafilter = {
      note: config.coingeckoApiKey
        ? "Megafilter section disabled: set ENABLE_MEGAFILTER=true to enable (Analyst key detected)."
        : "Megafilter section requires a CoinGecko Analyst API key (COINGECKO_API_KEY) and ENABLE_MEGAFILTER=true. The brief above uses the public GeckoTerminal API only.",
    };
  }
  return brief;
}
