// Self-test: builds memos for three real Solana tokens end-to-end against the
// live APIs and writes the JSON outputs next to this file.
// Run: npm test   (or: node test/selftest.js)

import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildMemo } from "../src/memo.js";
import { buildBrief } from "../src/brief.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Labels: large = USDC, mid = dogwifhat, longtail = an obscure token picked
// from the live GeckoTerminal new-pool feed on 2026-12-06 (see BUILD-LOG.md).
const TOKENS = [
  { label: "large-usdc", address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" },
  { label: "mid-wif", address: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm" },
  { label: "longtail", address: process.env.SELFTEST_LONGTAIL || "" },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function summarize(label, memo) {
  if (!memo.ok) return `${label}: FAILED — ${memo.error}`;
  const s = memo.sections;
  const lines = [
    `${label}: ${s.overview.name?.value || "?"} (${s.overview.symbol?.value || "?"}) verdict=${memo.verdict.level}`,
    `  price=${s.market.priceUsd?.value ?? "n/a"} mcap=${s.market.marketCapUsd?.value ?? "n/a"}`,
    `  mintAuth=${s.authority.mintAuthority ? s.authority.mintAuthority.value : "ERR"} freezeAuth=${s.authority.freezeAuthority ? s.authority.freezeAuthority.value : "ERR"}`,
    `  top10=${s.holders.top10Pct?.value ?? "n/a"}% flags=${memo.riskFlags.map((f) => f.code).join(",")}`,
  ];
  return lines.join("\n");
}

const results = [];
for (const t of TOKENS) {
  if (!t.address) {
    console.log(`${t.label}: SKIPPED (no address — set SELFTEST_LONGTAIL)`);
    continue;
  }
  const memo = await buildMemo(t.address);
  const out = path.join(__dirname, `output-${t.label}.json`);
  await writeFile(out, JSON.stringify(memo, null, 2));
  console.log(summarize(t.label, memo));
  console.log(`  -> ${out}`);
  results.push({ label: t.label, ok: memo.ok });
  await sleep(1500); // be gentle with public rate limits
}

const brief = await buildBrief();
const briefOut = path.join(__dirname, "output-brief.json");
await writeFile(briefOut, JSON.stringify(brief, null, 2));
console.log(
  `brief: ${brief.pools.length} pools, errors=${brief.errors.length}, megafilter=${brief.megafilter ? "present(note/stub)" : "absent"} -> ${briefOut}`
);

const failed = results.filter((r) => !r.ok);
if (failed.length) {
  console.error(`SELFTEST: ${failed.length} memo(s) failed`);
  process.exitCode = 1;
} else {
  console.log("SELFTEST: all memos built (individual sources may report errors inside the memo — that is by design)");
}
