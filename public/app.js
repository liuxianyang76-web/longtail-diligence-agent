// Front-end: renders the memo and the brief from the JSON APIs.
// Every figure is rendered with its source line, matching the API payload.

const $ = (s) => document.querySelector(s);

const fmtUsd = (n) =>
  n === null || n === undefined ? "n/a" : "$" + Number(n).toLocaleString("en-US", { maximumFractionDigits: 6 });
const fmtPct = (n) =>
  n === null || n === undefined ? "n/a" : (Number(n) > 0 ? "+" : "") + Number(n).toFixed(2) + "%";
const fmtNum = (n) => (n === null || n === undefined ? "n/a" : Number(n).toLocaleString("en-US"));
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function figRow(label, f, fmt = (v) => esc(v)) {
  if (!f) return "";
  if (f.error) return `<dt>${label}</dt><dd><span class="err">unavailable</span><span class="src">${esc(f.source)} — ${esc(f.error)}</span></dd>`;
  const v = f.value === null || f.value === undefined ? "none / n/a" : fmt(f.value);
  return `<dt>${label}</dt><dd>${v}<span class="src">${esc(f.source)} · ${esc(f.fetchedAt || "")}</span></dd>`;
}

// ---------- Tabs ----------
$("#tab-memo").addEventListener("click", () => switchTab("memo"));
$("#tab-brief").addEventListener("click", () => switchTab("brief"));
function switchTab(which) {
  $("#tab-memo").classList.toggle("active", which === "memo");
  $("#tab-brief").classList.toggle("active", which === "brief");
  $("#view-memo").hidden = which !== "memo";
  $("#view-brief").hidden = which !== "brief";
}

// ---------- Memo ----------
document.querySelectorAll(".ex").forEach((b) =>
  b.addEventListener("click", () => {
    $("#address").value = b.dataset.addr;
    $("#memo-form").requestSubmit();
  })
);

$("#memo-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const address = $("#address").value.trim();
  if (!address) return;
  $("#memo-status").textContent = "Fetching CoinGecko, GeckoTerminal and Solana RPC data…";
  $("#memo").innerHTML = "";
  try {
    const res = await fetch(`/api/memo?address=${encodeURIComponent(address)}`);
    const memo = await res.json();
    if (!memo.ok) {
      $("#memo-status").innerHTML = `<span class="err">${esc(memo.error || "Failed")}</span>`;
      return;
    }
    $("#memo-status").textContent = `Memo generated ${memo.finishedAt || memo.generatedAt}`;
    $("#memo").innerHTML = renderMemo(memo);
  } catch (err) {
    $("#memo-status").innerHTML = `<span class="err">${esc(err.message)}</span>`;
  }
});

function renderMemo(m) {
  const s = m.sections;
  const name = s.overview.name?.value || "Unknown token";
  const symbol = s.overview.symbol?.value || "";
  let html = `<div class="verdict ${m.verdict.level}">Risk readout: ${esc(m.verdict.level)} — ${esc(m.verdict.basis)}</div>`;

  html += `<div class="card"><h3>Overview</h3><dl class="kv">
    ${figRow("Name", s.overview.name)}
    ${figRow("Symbol", s.overview.symbol)}
    ${figRow("Mint", { value: m.address, source: "User input", fetchedAt: "" }, (v) => `<span class="mono">${esc(v)}</span>`)}
    ${s.overview.description?.value ? figRow("Description", s.overview.description, (v) => esc(v)) : ""}
    ${s.overview.error ? `<dt>Resolution</dt><dd><span class="err">${esc(s.overview.error)}</span></dd>` : ""}
  </dl></div>`;

  const mk = s.market;
  html += `<div class="card"><h3>Market &amp; liquidity</h3><dl class="kv">
    ${figRow("Price", mk.priceUsd, fmtUsd)}
    ${figRow("Market cap", mk.marketCapUsd, fmtUsd)}
    ${figRow("Fully diluted valuation", mk.fullyDilutedValuationUsd, fmtUsd)}
    ${figRow("24h volume", mk.totalVolume24hUsd, fmtUsd)}
    ${figRow("Total pool reserve (GT)", mk.totalReserveUsd, fmtUsd)}
    ${figRow("Price change 24h", mk.priceChange24hPct || mk.gtPriceChange24hPct, fmtPct)}
    ${figRow("Price change 7d", mk.priceChange7dPct, fmtPct)}
    ${figRow("Price change 30d", mk.priceChange30dPct, fmtPct)}
    ${mk.history30d ? figRow("30d history change", mk.history30d.changePct, fmtPct) : ""}
    ${mk.history30d ? figRow("30d high / low", { value: `${fmtUsd(mk.history30d.highUsd.value)} / ${fmtUsd(mk.history30d.lowUsd.value)}`, source: mk.history30d.changePct.source, fetchedAt: mk.history30d.changePct.fetchedAt }) : ""}
    ${mk.pools ? figRow("Pools found", { value: mk.pools.count, source: mk.pools.totalReserveUsd.source, fetchedAt: mk.pools.totalReserveUsd.fetchedAt }, fmtNum) : ""}
    ${mk.pools ? figRow("Pools total reserve", mk.pools.totalReserveUsd, fmtUsd) : ""}
    ${mk.coinGeckoError ? figRow("CoinGecko market data", mk.coinGeckoError) : ""}
  </dl></div>`;

  const au = s.authority;
  html += `<div class="card"><h3>Authority &amp; supply (Solana RPC)</h3><dl class="kv">
    ${au.error ? figRow("Mint account", au.error) : ""}
    ${figRow("Mint authority", au.mintAuthority, (v) => `<span class="mono">${esc(v)}</span>`)}
    ${figRow("Freeze authority", au.freezeAuthority, (v) => `<span class="mono">${esc(v)}</span>`)}
    ${figRow("Supply (UI)", au.supplyUi, fmtNum)}
    ${figRow("Decimals", au.decimals)}
    ${figRow("Token program", au.tokenProgram)}
    ${m.establishment ? figRow("Establishment tier", { value: `${m.establishment.tier} — ${m.establishment.basis}`, source: "Derived from the CoinGecko figures in this memo", fetchedAt: m.generatedAt }) : ""}
  </dl></div>`;

  const h = s.holders;
  html += `<div class="card"><h3>Holder concentration (Solana RPC)</h3><dl class="kv">
    ${h.error ? figRow("Largest accounts", h.error) : ""}
    ${figRow("Top 1 account share", h.top1Pct, (v) => Number(v).toFixed(2) + "%")}
    ${figRow("Top 10 accounts share", h.top10Pct, (v) => Number(v).toFixed(2) + "%")}
    ${figRow("Top 20 accounts share", h.top20Pct, (v) => Number(v).toFixed(2) + "%")}
  </dl>${h.note ? `<p class="src">${esc(h.note)}</p>` : ""}</div>`;

  if (s.comparables.peers?.length) {
    html += `<div class="card"><h3>Comparables — ${esc(s.comparables.categoryTried || "category")}</h3><table>
      <tr><th>Token</th><th>Price</th><th>Market cap</th><th>24h</th></tr>
      ${s.comparables.peers.map((p) => `<tr><td>${esc(p.name.value)} (${esc(p.symbol)})</td><td>${fmtUsd(p.priceUsd.value)}</td><td>${fmtUsd(p.marketCapUsd.value)}</td><td>${fmtPct(p.priceChange24hPct.value)}</td></tr>`).join("")}
      </table><span class="src">${esc(s.comparables.peers[0].priceUsd.source)}</span></div>`;
  } else if (s.comparables.note) {
    html += `<div class="card"><h3>Comparables</h3><p class="src">${esc(s.comparables.note)}</p></div>`;
  }

  html += `<div class="card"><h3>Risk flags</h3>${m.riskFlags
    .map((f) => `<div class="flag ${f.severity}"><span class="sev">${esc(f.severity)} · ${esc(f.code)}</span><br>${esc(f.message)}</div>`)
    .join("")}</div>`;

  html += `<p class="src">Token: ${esc(name)} ${symbol ? "(" + esc(symbol) + ")" : ""} · Generated ${esc(m.finishedAt || m.generatedAt)}</p>`;
  return html;
}

// ---------- Brief ----------
$("#brief-refresh").addEventListener("click", loadBrief);
async function loadBrief() {
  $("#brief-status").textContent = "Fetching newest Solana pools from GeckoTerminal…";
  try {
    const res = await fetch("/api/brief");
    const brief = await res.json();
    $("#brief-status").textContent = `Generated ${brief.generatedAt} · Source: ${brief.source || "see errors"}`;
    $("#brief").innerHTML = renderBrief(brief);
  } catch (err) {
    $("#brief-status").innerHTML = `<span class="err">${esc(err.message)}</span>`;
  }
}

function renderBrief(b) {
  let html = "";
  if (b.errors?.length) {
    html += `<div class="card"><span class="err">New-pool feed failed:</span> ${esc(JSON.stringify(b.errors))}</div>`;
  }
  html += `<div class="card"><table><tr><th>Pool</th><th>Age</th><th>Liquidity</th><th>24h volume</th><th>24h Δ</th><th>Buys/Sells</th><th>Risk</th><th>Flags</th></tr>`;
  for (const p of b.pools) {
    html += `<tr>
      <td>${esc(p.poolName)}<br><span class="src">${esc(p.dex || "")} · <span class="mono">${esc(p.poolAddress)}</span></span></td>
      <td>${p.ageHours === null ? "n/a" : p.ageHours + "h"}</td>
      <td>${fmtUsd(p.reserveUsd)}</td>
      <td>${fmtUsd(p.volume24hUsd)}</td>
      <td>${fmtPct(p.priceChange24hPct)}</td>
      <td>${p.txns24h.buys}/${p.txns24h.sells}</td>
      <td><span class="chip ${p.riskLevel}">${p.riskLevel}</span></td>
      <td>${p.flags.map(esc).join("; ") || "—"}</td></tr>`;
  }
  html += `</table></div>`;
  if (b.megafilter) {
    html += `<div class="card"><h3>CoinGecko megafilter (Analyst)</h3><p class="src">${esc(b.megafilter.note || "")}</p>${
      b.megafilter.error ? `<p class="err">${esc(JSON.stringify(b.megafilter.error))}</p>` : ""
    }${b.megafilter.rawCount !== null && b.megafilter.rawCount !== undefined ? `<p>Items returned: ${b.megafilter.rawCount} · <span class="src">${esc(b.megafilter.source || "")}</span></p>` : ""}</div>`;
  }
  return html;
}

// ---------- Deep links ----------
// ?address=<mint> pre-fills the form and runs the memo; ?tab=brief opens the
// brief tab and loads it. Lets judges land directly on live output, e.g.
//   /?address=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v
//   /?tab=brief
(function initFromQuery() {
  const q = new URLSearchParams(location.search);
  if (q.get("tab") === "brief") {
    switchTab("brief");
    loadBrief();
    return;
  }
  const addr = (q.get("address") || "").trim();
  if (addr) {
    $("#address").value = addr;
    $("#memo-form").requestSubmit();
  }
})();
