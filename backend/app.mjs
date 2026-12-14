import { RAW } from "./glossary.js";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};
const MAX_TEXT = 20000;

const TERMS = Object.keys(RAW).filter((t) => /^[\x20-\x7E]{2,40}$/.test(t));
const NORM = new Map(TERMS.map((t) => [t.toUpperCase(), t]));

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...CORS },
  });

let RE = null;
function regex() {
  if (RE) return RE;
  const sorted = TERMS.slice().sort((a, b) => b.length - a.length);
  const pat = sorted.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  try { RE = new RegExp(`(?<![\\p{L}\\p{N}_-])(?:${pat})(?![\\p{L}\\p{N}_-])`, "gu"); }
  catch { RE = new RegExp(`\\b(?:${pat})\\b`, "g"); }
  return RE;
}

function scan(text) {
  const re = regex();
  const found = [];
  const seen = new Set();
  let m;
  while ((m = re.exec(text)) && found.length < 500) {
    const canon = NORM.get(m[0].toUpperCase());
    if (!canon || seen.has(canon)) continue;
    seen.add(canon);
    found.push({ term: canon, def: RAW[canon], at: m.index, len: m[0].length });
  }
  return found;
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

    if (path === "/health" || path === "/api/health") {
      return json({ ok: true, terms: TERMS.length, max_text: MAX_TEXT });
    }

    if (path === "/deep" || path === "/api/deep") {
      if (request.method === "POST") {
        let body = {};
        try { body = await request.json(); } catch { return json({ ok: false, error: "bad_json" }, 400); }
        const text = String(body.text || "").slice(0, MAX_TEXT);
        return json({ ok: true, terms: TERMS.length, matches: scan(text) });
      }
      if (request.method !== "GET" && request.method !== "HEAD") return json({ ok: false, error: "method_not_allowed" }, 405);

      const q = (url.searchParams.get("term") || "").trim();
      if (q) {
        const hits = [];
        for (const raw of q.split(",").slice(0, 100)) {
          const canon = NORM.get(raw.trim().toUpperCase());
          if (canon) hits.push({ term: canon, def: RAW[canon] });
        }
        return json({ ok: true, terms: hits });
      }

      const safe = String(url.searchParams.get("class") || "plain").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 24) || "plain";
      const items = TERMS.map((t) => `<b>${t}</b> — ${RAW[t]}`);
      const out = {};
      out[safe] = { n: items.length, k: items.length, pl: items.length !== 1, sd: items.length !== 1, t: items, u: items.map((i) => `<small>${i}</small>`) };
      return json(out);
    }

    if (path === "/library" || path === "/api/library") {
      // Catalog source for the app's "sync" button: the same books served as static JSON.
      const r = await fetch(new URL("/data/books.json", request.url).toString(), { cf: { cacheTtl: 60 } });
      if (!r.ok) return json({ ok: false, error: "catalog_unavailable" }, 502);
      const cat = await r.json();
      return json({ ok: true, at: new Date().toISOString(), books: Array.isArray(cat.books) ? cat.books : [] });
    }

    return json({ ok: false, error: "not_found" }, 404);
  },
};
