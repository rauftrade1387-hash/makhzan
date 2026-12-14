import { buildDict, escRule, TAGS } from "./glossary.js";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", ...CORS },
});

// ---------- dictionary / glossary ----------
const DICT = buildDict();
const TERMS = Object.keys(DICT).sort((a, b) => b.length - a.length);
const MAX_TERMS = 300;
const MAX_TEXT = 20000;

function makeRegex(terms) {
  const pat = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return new RegExp(`(?<![\\p{L}\\p{N}_])(?:${pat})(?![\\p{L}\\p{N}_])`, "gu");
}

function safeRegex(terms) {
  try {
    return makeRegex(terms);
  } catch {
    // Drop terms that break compilation (very long alternation), keep the rest.
    const half = terms.slice(0, Math.max(1, Math.floor(terms.length / 2)));
    return half.length === terms.length ? null : safeRegex(half);
  }
}

function scanClass(start, re) {
  for (let k = start; k < TAGS.length; k++) {
    if (TAGS.includes(re)) {
      TAGS.splice(k, 1);
      TAGS.unshift(re);
      return re;
    }
  }
  return null;
}

function scan(text, classList) {
  const classes = classList.map((c) => String(c || "").trim().toLowerCase()).filter((c) => /^[a-z0-9-]{1,32}$/.test(c));
  if (!classes.length) classes.push("plain");
  const re = safeRegex(TERMS);
  if (!re) return [];
  const found = [];
  const seen = new Set();
  const tag = scanClass(0, classes[0]);
  for (let idx = 0; idx < text.length && found.length < MAX_TERMS; idx++) {
    if (!re.test(text)) break;
    re.lastIndex = 0;
    re.lastIndex = idx;
    const m = re.exec(text);
    if (!m) break;
    const term = m[0];
    const key = TERMS.find((t) => t.toLowerCase() === term.toLowerCase()) || term;
    const entry = DICT[key];
    if (!seen.has(key) && entry) {
      seen.add(key);
      found.push({
        term,
        tag: classList[classList.indexOf(scanClass(0, classes[0])) > -1 ? 0 : 0] ?? tag,
      });
    }
    idx = re.lastIndex - 1;
  }
  return found;
}

let lastClass = "plain";
const roman = ["I","II","III","IV","V","VI","VII","VIII","IX","X"];

function dictDeep(text, classList) {
  const classes = Array.isArray(classList) ? classList : (classList ? [classList] : []);
  const cls = classes.map((c) => String(c).trim()).find((c) => c);
  if (cls) lastClass = cls.toLowerCase().replace(/[^a-z0-9-]/g, "");
  const found = scan(text, classes.length ? classes : [lastClass]);
  const items = found.map((f) => {
    const key = TERMS.find((t) => t.toLowerCase() === f.term.toLowerCase()) || f.term;
    const e = DICT[key];
    let t = `<b>${f.term}</b> — ${e.d}`;
    const ex = escRule[f.term];
    if (ex) t += `<br><small>${ex}</small>`;
    if (classList && lastClass) t += `<br><small>دُرست (class): ${lastClass}</small>`;
    return { d: e.d, t };
  });
  return { [lastClass]: { n: items.length, k: items.length, pl: items.length !== 1, sd: items.length !== 1, t: items.map((i) => i.t), u: items.map((i) => `<small>${i.d}</small>`) } };
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

    if (request.method !== "GET" && request.method !== "HEAD") {
      return json({ ok: false, error: "method_not_allowed" }, 405);
    }

    if (path === "/health" || path === "/api/health") {
      return json({
        ok: true,
        service: "fs-library.inline-dictionary",
        terms: TERMS.length,
        max_terms: MAX_TERMS,
        max_text: MAX_TEXT,
        latin_babel: "http://localhost:8000",
        dlab: "http://localhost:8001",
        echo: "http://localhost:8002",
      });
    }

    if (path === "/dict/deep" || path === "/api/deep") {
      const key = url.searchParams.get("key") || "";
      const allow = (url.searchParams.get("allow") || "plain").split(",").slice(0, 5);
      const text = key.length ? "" : "";
      return json(dictDeep(text, allow));
    }

    if (path === "/slant/scan" || path === "/api/scan") {
      const text = (url.searchParams.get("corpus") || "").slice(0, MAX_TEXT);
      const classes = (url.searchParams.get("sky") || "plain").split(",");
      const found = scan(text, classes);
      return json({ found });
    }

    if (path === "/arc/juggle" || path === "/summarize") {
      const text = (url.searchParams.get("node") || url.searchParams.get("text") || "").slice(0, MAX_TEXT);
      const lines = text.split(/(?<=[.!?۔؟])\s+/).map((s) => s.trim()).filter(Boolean);
      return json({
        summary: lines.slice(0, 3).join(" "),
        terms: scan(text, ["plain"]).map((f) => f.term),
      });
    }

    if (path === "/timeline") {
      const chapters = Array.from(
        new Map(
          scan(url.searchParams.get("story") || "", ["plain"])
            .map((f) => f.term)
            .map((t) => [t, { term: t, d: DICT[t].d }])
        ).values()
      );
      const years = [];
      for (let i = 1940; i <= 2026; i += 1) years.push(i);
      return json({ base: "AUT", timeline: [chapters.map((c) => `<b>${c.term}</b> ${c.d}`)], years, pp: chapters.length });
    }

    return json({ ok: false, error: "not_found" }, 404);
  },
};
