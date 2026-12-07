// Due-diligence memo builder.
// Every figure carries { value, source, fetchedAt }. If a data source fails,
// the section records the failure instead of inventing a number.

import { tokenByContract, marketChartByContract, categoryMarkets } from "./coingecko.js";
import { gtTokenInfo, gtTokenPools, gtPoolOhlcvDay } from "./geckoterminal.js";
import { getMintInfo, getLargestAccounts, concentrationPct } from "./solana.js";
import { nowIso } from "./util.js";

const ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

// "Top pool" = the token's main market: highest 24h volume, reserve as
// tie-break. (Reserve alone can crown an obscure pool with a stale or
// mispriced reserve figure; API return order is not meaningful either.)
function pickTopPool(pools) {
  if (!Array.isArray(pools) || !pools.length) return null;
  return pools.reduce((best, p) => {
    if (!best) return p;
    const vol = Number(p.attributes.volume_usd?.h24 || 0);
    const bestVol = Number(best.attributes.volume_usd?.h24 || 0);
    if (vol !== bestVol) return vol > bestVol ? p : best;
    return Number(p.attributes.reserve_in_usd || 0) > Number(best.attributes.reserve_in_usd || 0)
      ? p
      : best;
  }, null);
}

function fig(value, res) {
  return { value, source: res.source, fetchedAt: res.fetchedAt };
}
function failedFig(res) {
  return {
    value: null,
    source: res.source,
    fetchedAt: res.fetchedAt,
    error: res.error ? `HTTP ${res.error.status ?? "?"}${res.error.message ? " — " + res.error.message : ""}` : "request failed",
  };
}

export async function buildMemo(address) {
  if (!ADDRESS_RE.test(address)) {
    return { ok: false, error: "Not a valid base58 Solana mint address (32–44 chars)." };
  }
  const startedAt = nowIso();

  // Fan out. Sequential where a later call depends on an earlier result.
  const [cg, gtInfo, mint, largest] = await Promise.all([
    tokenByContract(address),
    gtTokenInfo(address),
    getMintInfo(address),
    getLargestAccounts(address),
  ]);
  const gtPools = await gtTokenPools(address);

  const memo = {
    ok: true,
    address,
    generatedAt: startedAt,
    sections: {},
    riskFlags: [],
    verdict: null,
  };

  // ---------- Overview ----------
  const overview = { name: null, symbol: null, description: null, links: {} };
  if (cg.ok) {
    overview.name = fig(cg.data.name ?? null, cg);
    overview.symbol = fig(cg.data.symbol ? cg.data.symbol.toUpperCase() : null, cg);
    overview.description = fig(
      cg.data.description && cg.data.description.en
        ? cg.data.description.en.slice(0, 600)
        : null,
      cg
    );
    overview.links = {
      homepage: (cg.data.links && cg.data.links.homepage || []).filter(Boolean),
      twitter: cg.data.links && cg.data.links.twitter_screen_name
        ? `https://x.com/${cg.data.links.twitter_screen_name}`
        : null,
    };
    overview.coingeckoId = cg.data.id;
  } else if (gtInfo.ok) {
    const a = gtInfo.data.data.attributes;
    overview.name = fig(a.name ?? null, gtInfo);
    overview.symbol = fig(a.symbol ?? null, gtInfo);
    overview.coingeckoId = a.coingecko_coin_id || null;
  } else {
    overview.error = "Token not resolvable on CoinGecko or GeckoTerminal.";
    overview.coinGeckoError = failedFig(cg);
    overview.geckoTerminalError = failedFig(gtInfo);
  }
  memo.sections.overview = overview;

  // ---------- Market & liquidity ----------
  const market = {};
  if (cg.ok && cg.data.market_data) {
    const md = cg.data.market_data;
    market.priceUsd = fig(md.current_price?.usd ?? null, cg);
    market.marketCapUsd = fig(md.market_cap?.usd ?? null, cg);
    market.fullyDilutedValuationUsd = fig(md.fully_diluted_valuation?.usd ?? null, cg);
    market.totalVolume24hUsd = fig(md.total_volume?.usd ?? null, cg);
    market.priceChange24hPct = fig(md.price_change_percentage_24h ?? null, cg);
    market.priceChange7dPct = fig(md.price_change_percentage_7d ?? null, cg);
    market.priceChange30dPct = fig(md.price_change_percentage_30d ?? null, cg);
    market.athUsd = fig(md.ath?.usd ?? null, cg);
    market.athChangePct = fig(md.ath_change_percentage?.usd ?? null, cg);
  } else {
    market.coinGeckoError = failedFig(cg);
  }
  if (gtInfo.ok) {
    const a = gtInfo.data.data.attributes;
    if (!market.priceUsd) market.priceUsd = fig(a.price_usd ?? null, gtInfo);
    if (!market.marketCapUsd) market.marketCapUsd = fig(a.market_cap_usd ?? null, gtInfo);
    if (!market.fullyDilutedValuationUsd)
      market.fullyDilutedValuationUsd = fig(a.fdv_usd ?? null, gtInfo);
    if (!market.totalVolume24hUsd)
      market.totalVolume24hUsd = fig(a.volume_usd?.h24 ?? null, gtInfo);
    market.totalReserveUsd = fig(a.total_reserve_in_usd ?? null, gtInfo);
    market.gtPriceChange24hPct = fig(a.price_change_percentage?.h24 ?? null, gtInfo);
  } else if (!market.priceUsd) {
    market.geckoTerminalError = failedFig(gtInfo);
  }

  // Price history: CoinGecko market_chart, else top-pool OHLCV fallback.
  const chart = await marketChartByContract(address, 30);
  if (chart.ok && chart.data && Array.isArray(chart.data.prices) && chart.data.prices.length > 1) {
    const prices = chart.data.prices.map((p) => p[1]);
    const first = prices[0];
    const last = prices[prices.length - 1];
    market.history30d = {
      changePct: fig(first ? ((last - first) / first) * 100 : null, chart),
      highUsd: fig(Math.max(...prices), chart),
      lowUsd: fig(Math.min(...prices), chart),
      points: prices.length,
    };
  } else {
    market.historyError = failedFig(chart);
    const topPool = gtPools.ok ? pickTopPool(gtPools.data.data) : null;
    if (topPool) {
      const poolAddr = topPool.attributes.address;
      const ohlcv = await gtPoolOhlcvDay(poolAddr, 30);
      if (ohlcv.ok && ohlcv.data?.data?.attributes?.ohlcv_list?.length > 1) {
        const list = ohlcv.data.data.attributes.ohlcv_list; // [ts, o, h, l, c, v], newest first
        const closes = list.map((c) => c[4]).reverse();
        const first = closes[0];
        const last = closes[closes.length - 1];
        market.history30d = {
          changePct: fig(first ? ((last - first) / first) * 100 : null, ohlcv),
          highUsd: fig(Math.max(...list.map((c) => c[2])), ohlcv),
          lowUsd: fig(Math.min(...list.map((c) => c[3])), ohlcv),
          points: closes.length,
          note: `Fallback: daily OHLCV of top pool ${poolAddr}`,
        };
      }
    }
  }

  // Pools summary (GeckoTerminal)
  if (gtPools.ok && Array.isArray(gtPools.data.data)) {
    const pools = gtPools.data.data;
    const totalReserve = pools.reduce(
      (s, p) => s + Number(p.attributes.reserve_in_usd || 0),
      0
    );
    const top = pickTopPool(pools);
    market.pools = {
      count: pools.length,
      totalReserveUsd: fig(totalReserve, gtPools),
      topPool: top
        ? {
            name: top.attributes.name,
            dex: top.relationships?.dex?.data?.id ?? null,
            reserveUsd: fig(top.attributes.reserve_in_usd ?? null, gtPools),
            volume24hUsd: fig(top.attributes.volume_usd?.h24 ?? null, gtPools),
            createdAt: top.attributes.pool_created_at ?? null,
          }
        : null,
    };
  } else {
    market.poolsError = failedFig(gtPools);
  }
  memo.sections.market = market;

  // ---------- Authority & supply (Solana RPC) ----------
  const auth = {};
  if (mint.ok) {
    auth.mintAuthority = fig(mint.data.mintAuthority, mint); // null = revoked/none
    auth.freezeAuthority = fig(mint.data.freezeAuthority, mint);
    auth.supplyUi = fig(mint.data.supplyUi, mint);
    auth.decimals = fig(mint.data.decimals, mint);
    auth.tokenProgram = fig(
      mint.data.isToken2022 ? "Token-2022 (TokenzQdB…)" : "SPL Token (Tokenkeg…)",
      mint
    );
  } else {
    auth.error = failedFig(mint);
  }
  memo.sections.authority = auth;

  // ---------- Holder concentration (Solana RPC) ----------
  const holders = {};
  if (largest.ok && mint.ok) {
    holders.top1Pct = fig(concentrationPct(largest.data, mint.data.supplyRaw, 1), largest);
    holders.top10Pct = fig(concentrationPct(largest.data, mint.data.supplyRaw, 10), largest);
    holders.top20Pct = fig(concentrationPct(largest.data, mint.data.supplyRaw, 20), largest);
    holders.accountsReturned = largest.data.length;
    holders.note =
      "Largest token accounts may include liquidity-pool vaults and exchange wallets, not only individual holders.";
    holders.top5 = largest.data.slice(0, 5).map((a) => ({
      address: a.address,
      uiAmount: a.uiAmount,
      pct: concentrationPct([a], mint.data.supplyRaw, 1),
    }));
  } else {
    holders.error = failedFig(largest.ok ? mint : largest);
  }
  memo.sections.holders = holders;

  // ---------- Comparables (only if CoinGecko resolved the token) ----------
  const comparables = {};
  if (cg.ok && Array.isArray(cg.data.categories) && cg.data.categories.length) {
    // Best effort: slugify the first category name into a markets query.
    // If CoinGecko has no such category id, the call fails and we say so.
    const slug = cg.data.categories[0]
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const cm = await categoryMarkets(slug);
    if (cm.ok && Array.isArray(cm.data) && cm.data.length) {
      comparables.categoryTried = cg.data.categories[0];
      comparables.peers = cm.data
        .filter((c) => c.id !== cg.data.id)
        .slice(0, 5)
        .map((c) => ({
          name: fig(c.name, cm),
          symbol: (c.symbol || "").toUpperCase(),
          priceUsd: fig(c.current_price ?? null, cm),
          marketCapUsd: fig(c.market_cap ?? null, cm),
          priceChange24hPct: fig(c.price_change_percentage_24h ?? null, cm),
        }));
    } else {
      comparables.note = `Category markets lookup failed for "${cg.data.categories[0]}" (slug "${slug}"); comparables unavailable.`;
      comparables.error = failedFig(cm);
    }
  } else if (!cg.ok) {
    comparables.note = "Skipped: token not listed on CoinGecko, so no category context is available.";
  } else {
    comparables.note = "Token lists no CoinGecko categories; comparables unavailable.";
  }
  memo.sections.comparables = comparables;

  // ---------- Establishment profile (observable scale signals) ----------
  // Used ONLY to present authority flags in context — never to hide them.
  // Signals are observable data: CoinGecko listing presence, market cap,
  // market-cap rank, genesis date. No judgement about the issuer is made.
  const estMcap = market.marketCapUsd?.value ?? null;
  const estRank = cg.ok
    ? (cg.data.market_cap_rank ?? cg.data.market_data?.market_cap_rank ?? null)
    : null;
  const estGenesis = cg.ok ? (cg.data.genesis_date ?? null) : null;
  const estTier =
    cg.ok && estMcap !== null && estMcap >= 1_000_000_000
      ? "established"
      : cg.ok
        ? "listed"
        : "unlisted";
  const estSignals = [];
  if (cg.ok) estSignals.push("listed on CoinGecko");
  if (estMcap !== null)
    estSignals.push(`market cap $${Math.round(estMcap).toLocaleString("en-US")}`);
  if (estRank !== null) estSignals.push(`CoinGecko market-cap rank #${estRank}`);
  if (estGenesis) estSignals.push(`genesis date ${estGenesis}`);
  memo.establishment = {
    tier: estTier,
    signals: estSignals,
    basis: estSignals.length
      ? `Observable scale signals: ${estSignals.join("; ")}. Tier "established" requires a CoinGecko listing and market cap ≥ $1B.`
      : "Not listed on CoinGecko; no observable scale signals.",
  };

  // ---------- Risk flags ----------
  const flags = [];
  const add = (severity, code, message, evidence) =>
    flags.push({ severity, code, message, evidence });

  if (mint.ok) {
    // Established-asset nuance: a retained mint/freeze authority on a large,
    // CoinGecko-listed asset is a common by-design pattern (regulated
    // stablecoins keep mint authority for issuance/redemption and freeze
    // authority for compliance freezes). It is flagged in full — holder
    // address included — but as "context", not scored like the same setting
    // on an unlisted long-tail token, where an unknown holder could inflate
    // supply or freeze accounts unnoticed.
    const established = estTier === "established";
    const scaleNote = `Observable scale: ${estSignals.join("; ")}.`;
    if (mint.data.mintAuthority) {
      if (established) {
        add(
          "context",
          "MINT_AUTHORITY_RETAINED",
          `Mint authority is retained — the holder can still increase supply. ${scaleNote} Retained mint authority is a common by-design pattern at this scale: regulated stablecoins, for example, keep it for issuance and redemption. The authority is shown in full (see evidence); it is presented as context rather than scored like a live mint authority on an unlisted long-tail token.`,
          mint.data.mintAuthority
        );
      } else {
        add(
          "high",
          "MINT_AUTHORITY_ACTIVE",
          "Mint authority is still set — the supply can be increased at any time by the authority holder.",
          mint.data.mintAuthority
        );
      }
    } else {
      add("info", "MINT_AUTHORITY_REVOKED", "Mint authority is revoked (none) — supply is fixed.", null);
    }
    if (mint.data.freezeAuthority) {
      if (established) {
        add(
          "context",
          "FREEZE_AUTHORITY_RETAINED",
          `Freeze authority is retained — the holder can freeze token accounts. ${scaleNote} Retained freeze authority is a common by-design pattern at this scale: regulated issuers, for example, keep it for compliance freezes. The authority is shown in full (see evidence); it is presented as context rather than scored like a live freeze authority on an unlisted long-tail token.`,
          mint.data.freezeAuthority
        );
      } else {
        add(
          "medium",
          "FREEZE_AUTHORITY_ACTIVE",
          "Freeze authority is set — the authority can freeze holder token accounts.",
          mint.data.freezeAuthority
        );
      }
    } else {
      add("info", "FREEZE_AUTHORITY_REVOKED", "Freeze authority is revoked (none).", null);
    }
  } else {
    add("medium", "MINT_UNREADABLE", "Mint account could not be read via Solana RPC; authority/supply checks unavailable.", null);
  }

  if (holders.top10Pct && holders.top10Pct.value !== null) {
    const v = holders.top10Pct.value;
    if (v >= 50)
      add("high", "HOLDER_CONCENTRATION_HIGH", `Top 10 token accounts hold ${v.toFixed(2)}% of supply.`, `${v}%`);
    else if (v >= 25)
      add("medium", "HOLDER_CONCENTRATION_ELEVATED", `Top 10 token accounts hold ${v.toFixed(2)}% of supply.`, `${v}%`);
  }
  if (holders.top1Pct && holders.top1Pct.value !== null && holders.top1Pct.value >= 30) {
    add("high", "SINGLE_HOLDER_DOMINANT", `Largest single token account holds ${holders.top1Pct.value.toFixed(2)}% of supply (may be a pool vault — verify).`, `${holders.top1Pct.value}%`);
  }

  const reserve = market.pools?.totalReserveUsd?.value ?? market.totalReserveUsd?.value;
  if (reserve !== null && reserve !== undefined) {
    if (reserve < 10_000)
      add("high", "LIQUIDITY_THIN", `Total pool liquidity is only $${Number(reserve).toLocaleString("en-US")} — exits can move price violently.`, `$${reserve}`);
    else if (reserve < 100_000)
      add("medium", "LIQUIDITY_LOW", `Total pool liquidity is $${Number(reserve).toLocaleString("en-US")} — thin for anything but small trades.`, `$${reserve}`);
  }
  if (market.pools?.topPool?.createdAt) {
    const ageH = (Date.now() - new Date(market.pools.topPool.createdAt).getTime()) / 3.6e6;
    if (ageH < 24)
      add("medium", "POOL_VERY_NEW", `Top pool is ${ageH.toFixed(1)} hours old — new pools carry elevated rug risk.`, market.pools.topPool.createdAt);
  }
  const chg = market.priceChange24hPct?.value ?? market.gtPriceChange24hPct?.value;
  if (chg !== null && chg !== undefined && Math.abs(chg) >= 50) {
    add("medium", "PRICE_VOLATILITY_EXTREME", `Price moved ${chg.toFixed(1)}% in 24h.`, `${chg}%`);
  }
  if (!cg.ok) {
    add("info", "NOT_ON_COINGECKO", "Token is not listed on CoinGecko's coin index (market section relies on GeckoTerminal onchain data).", null);
  }
  memo.riskFlags = flags;

  // ---------- Verdict ----------
  const highs = flags.filter((f) => f.severity === "high").length;
  const meds = flags.filter((f) => f.severity === "medium").length;
  const ctxs = flags.filter((f) => f.severity === "context").length;
  memo.verdict = {
    level: highs > 0 ? "High" : meds > 0 ? "Elevated" : "Low",
    basis:
      `${highs} high, ${meds} medium, ${flags.filter((f) => f.severity === "info").length} informational flags` +
      (ctxs
        ? `; plus ${ctxs} contextualised authority flag(s) — establishment tier "${estTier}" (${estSignals.join("; ")}): retained authorities shown in full above, presented as context, not scored.`
        : ".") +
      ` Rule-based from the fetched data above; not financial advice.`,
  };
  memo.finishedAt = nowIso();
  return memo;
}
