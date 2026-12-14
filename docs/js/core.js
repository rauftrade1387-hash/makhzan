// core.js — data bootstrap + dictionary engine
(function () {
  const API = "api";
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const store = {
    get(k, d) { try { const v = localStorage.getItem("fsl." + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("fsl." + k, JSON.stringify(v)); } catch (e) {} }
  };

  const State = {
    books: [], dict: null, topics: ["همه"], view: "shelf",
    filter: { topic: "همه", q: "", lang: "all" },
    manifest: {}, marks: store.get("marks", {}), progress: store.get("progress", {}),
    saved: store.get("saved", []), recent: store.get("recent", []),
    online: navigator.onLine
  };
  window.App = { State, $, $$, esc, store, API, trace: [] };
  window.App.DATA = null; // assigned at the end of this module

  // ---------- dictionary ----------
  const Dict = {
    exact: new Map(), terms: [], re: null, state: "idle",
    loadUrl(url) {
      const u = url || this.next;
      if (!u) throw new Error("no-dict-endpoint");
      const prev = this.next;
      this.next = null;
      return fetch(u, { cache: "no-store" }).then((r) => {
        if (!r.ok) { this.next = prev; throw new Error("dict " + r.status); }
        return r.json();
      }).then((j) => {
        const list = Array.isArray(j && j.terms) ? j.terms : [];
        const obj = {};
        for (const it of list) if (it && it.t && it.d) obj[String(it.t).trim()] = String(it.d);
        if (!Object.keys(obj).length) { this.next = prev; throw new Error("dict-empty"); }
        this.set(obj);
        this.source = u.includes("/api/") ? "api" : "file";
        this.next = null;
        this.state = "ok";
        return this.terms.length;
      });
    },
    async load() {
      this.state = "loading";
      const started = Date.now();
      let obj = null;
      try {
        const r = await fetch(DATA.base() + "data/dict.json?v=" + (window.__ASSET_VER__ || "1"), { cache: "no-store" });
        if (!r.ok) throw new Error("dict-file " + r.status);
        const j = await r.json();
        const list = Array.isArray(j && j.terms) ? j.terms : [];
        obj = {};
        for (const it of list) {
          if (!it || !it.t || !it.d) continue;
          obj[String(it.t).trim()] = String(it.d);
        }
        if (!Object.keys(obj).length) throw new Error("dict-empty");
        this.source = "file";
      } catch (e) {
        const r = await fetch(API + "/deep", { headers: { accept: "application/json" } });
        if (!r.ok) throw new Error("dict " + r.status);
        const j = await r.json();
        obj = {};
        for (const cls of Object.keys(j)) {
          const e2 = j[cls];
          if (!e2 || !Array.isArray(e2.t)) continue;
          for (const item of e2.t) {
            const m = /^<b>(.*?)<\/b>\s*—\s*([\s\S]*)$/.exec(item || "");
            if (!m) continue;
            const term = m[1].replace(/<[^>]+>/g, "").trim();
            const def = m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
            if (term && def && !obj[term]) obj[term] = def;
          }
        }
        if (!Object.keys(obj).length) throw new Error("dict-shape");
        this.source = "api";
      }
      this.set(obj);
      this.state = "ok@" + (Date.now() - started) + "ms";
      return this.terms.length;
    },
    set(obj) {
      this.exact = new Map();
      for (const k of Object.keys(obj)) this.exact.set(k.toUpperCase(), { term: k, def: obj[k] });
      this.terms = Object.keys(obj).sort((a, b) => b.length - a.length);
      const pat = this.terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
      try { this.re = new RegExp("(?<![A-Za-z0-9_/-])(?:" + pat + ")(?![A-Za-z0-9_/-])", "g"); }
      catch (e) { this.re = new RegExp("\\b(?:" + pat + ")\\b", "g"); }
    },
    lookup(word) {
      if (!word) return null;
      const k = String(word).toUpperCase().replace(/[.,;:]+$/, "");
      return this.exact.get(k) || null;
    },
    // Inspect any page text: return matches with char offsets, skipping <script>/<style>.
    inspect(text) {
      if (!this.re || !text) return [];
      const lower = text.toLowerCase();
      const skip = [];
      for (const tag of ["script", "style", "noscript", "template"]) {
        let i = 0;
        while ((i = lower.indexOf("<" + tag, i)) !== -1) {
          const end = lower.indexOf("</" + tag, i);
          skip.push([i, end === -1 ? text.length : end]);
          i = end === -1 ? text.length : end;
        }
      }
      const out = [];
      this.re.lastIndex = 0;
      let m;
      while ((m = this.re.exec(text)) && out.length < 400) {
        const at = m.index;
        if (skip.some(([a, b]) => at >= a && at < b)) continue;
        const hit = this.exact.get(m[0].toUpperCase());
        if (hit) out.push({ term: hit.term, def: hit.def, at, len: m[0].length });
      }
      return out;
    }
  };
  window.Dict = Dict;

  // ---------- data ----------
  const DATA = {
    base() {
      try {
        const u = new URL(document.baseURI);
        const parts = u.pathname.split("/").filter(Boolean);
        if (u.hostname.indexOf("github.io") !== -1) {
          if (parts.length > 1) { parts.pop(); return "/" + parts.join("/") + "/"; }
          return "/";
        }
      } catch (e) {}
      return "";
    },
    async books() {
      const url = DATA.base() + "data/books.json?v=" + (window.__ASSET_VER__ || "1");
      let j = null;
      try {
        const r = await fetch(url, { cache: "no-store" });
        if (!r.ok) throw new Error("books " + r.status);
        j = await r.json();
      } catch (e) {
        if (navigator.onLine) throw e;
        try { j = DATA.cached(); } catch (e2) { throw e; }
      }
      if (!j || !Array.isArray(j.books) || !j.books.length) throw new Error("books-empty");
      return j.books;
    },
    async manifest() {
      try {
        const r = await fetch(DATA.base() + "data/manifest.json?v=" + Date.now(), { cache: "no-store" });
        if (!r.ok) return {};
        const j = await r.json();
        const map = {};
        for (const f of (j.files || [])) map[f.id] = f;
        return map;
      } catch (e) { return {}; }
    },
    async sync() {
      const r = await fetch(API + "/library", { headers: { accept: "application/json" }, cache: "no-store" });
      if (!r.ok) throw new Error("library " + r.status);
      const j = await r.json();
      const books = Array.isArray(j.books) ? j.books : [];
      if (!books.length) throw new Error("library-empty");
      const cur = JSON.parse(localStorage.getItem("fsl.books.cache") || '{"books":[]}').books || [];
      const curMap = new Map(cur.map((b) => [b.id, b]));
      const merged = books.map((b) => Object.assign({}, curMap.get(b.id) || {}, b));
      const norm = merged.map((b) => {
        if (!b.file && b.file_url) b.file = b.file_url;
        return b;
      });
      store.set("dict.cache", dictSnapshot());
      localStorage.setItem("fsl.books.cache", JSON.stringify({ at: Date.now(), books: norm }));
      return norm;
    },
    cached() {
      try { return JSON.parse(localStorage.getItem("fsl.books.cache") || "{}"); } catch (e) { return {}; }
    }
  };
  function dictSnapshot() {
    const o = {};
    for (const [k, v] of Dict.exact) o[v.term] = v.def;
    return o;
  }
  window.DATA = DATA;
  window.App.DATA = DATA;
})();
