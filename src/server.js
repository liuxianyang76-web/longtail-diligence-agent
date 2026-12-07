// Long-Tail Due Diligence Agent — HTTP server (Node built-ins only).
// Routes:
//   GET /                -> web UI (memo + brief tabs)
//   GET /api/health      -> status incl. whether a CoinGecko key is configured
//   GET /api/memo?address=<solana mint>
//   GET /api/brief       -> newest-pool risk brief
// The CoinGecko key, if any, is used server-side only and never exposed.

import http from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { config } from "./util.js";
import { buildMemo } from "./memo.js";
import { buildBrief } from "./brief.js";
import { coingeckoStatus } from "./coingecko.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "..", "public");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj, null, 2);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  try {
    if (url.pathname === "/api/health") {
      return sendJson(res, 200, {
        ok: true,
        service: "long-tail-due-diligence-agent",
        coingecko: coingeckoStatus(),
        megafilter: {
          enabled: config.megafilterEnabled && Boolean(config.coingeckoApiKey),
          flagSet: config.megafilterEnabled,
          keyPresent: Boolean(config.coingeckoApiKey),
        },
        solanaRpc: config.solanaRpcUrl,
      });
    }
    if (url.pathname === "/api/memo") {
      const address = (url.searchParams.get("address") || "").trim();
      if (!address) return sendJson(res, 400, { ok: false, error: "Missing ?address=" });
      const memo = await buildMemo(address);
      return sendJson(res, memo.ok ? 200 : 400, memo);
    }
    if (url.pathname === "/api/brief") {
      const brief = await buildBrief();
      return sendJson(res, 200, brief);
    }
    // Static files
    const rel = url.pathname === "/" ? "index.html" : url.pathname.replace(/^\/+/, "");
    const filePath = path.join(PUBLIC_DIR, rel);
    if (!filePath.startsWith(PUBLIC_DIR)) return sendJson(res, 403, { error: "forbidden" });
    const data = await readFile(filePath);
    res.writeHead(200, {
      "content-type": MIME[path.extname(filePath)] || "application/octet-stream",
    });
    return res.end(data);
  } catch (err) {
    if (err && err.code === "ENOENT") return sendJson(res, 404, { error: "not found" });
    console.error(err);
    return sendJson(res, 500, { ok: false, error: String(err && err.message ? err.message : err) });
  }
});

server.listen(config.port, () => {
  console.log(
    `Long-Tail Due Diligence Agent listening on http://localhost:${config.port}` +
      ` (CoinGecko key: ${config.coingeckoApiKey ? "configured" : "not set — public endpoints"})`
  );
});
