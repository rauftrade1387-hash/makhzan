// ui.js — views, interactions, reader and inline dictionary
(function () {
  const { State, $, $$, esc, store, API, DATA } = window.App;
  const D = () => window.Dict || { terms: [], load: async () => 0 };

  function toast(msg) {
    let t = $("#toast");
    if (!t) { t = document.createElement("div"); t.id = "toast"; t.className = "toast"; document.body.appendChild(t); }
    t.textContent = msg; t.classList.add("show");
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), 2400);
  }

  async function init() {
    renderNet();
    window.addEventListener("online", () => { State.online = true; renderNet(); toast("آنلاین شدی"); });
    window.addEventListener("offline", () => { State.online = false; renderNet(); toast("اتصال اینترنت قطع است"); });

    // dictionary first (needed for reader), tolerate failure
    window.App.trace.push("boot:dict");
    try { await D().load(); store.set("dict.count", D().terms.length); }
    catch (e) {
      const c = store.get("dict.cache", null);
      if (c) D().set(c);
      else if (window.Dictionary && window.Dictionary.offlineDict) window.Dictionary.offlineDict();
    }
    if (!D().terms.length && window.Dictionary && window.Dictionary.offlineDict) window.Dictionary.offlineDict();

    window.App.trace.push("boot:books");
    try {
      State.books = await DATA.books();
      store.set("books.cache", State.books);
      if (!D().terms.length) {
        try { await D().load(); } catch (e3) { if (window.Dictionary && window.Dictionary.offlineDict) window.Dictionary.offlineDict(); }
      }
      if (D().terms.length) {
        const snap = {};
        for (const [k, v] of D().exact) snap[v.term] = v.def;
        store.set("dict.cache", snap);
      }
    } catch (e) {
      window.App.trace.push("books:fail:" + String(e) + " @ " + ((e && e.stack || "").split("\n").slice(0,2).join(" / ")));
      const c1 = store.get("books.cache", null);
      const c2 = (DATA.cached() || {}).books;
      const c = Array.isArray(c1) && c1.length ? c1 : (Array.isArray(c2) && c2.length ? c2 : null);
      if (c) {
        State.books = c;
        try { await D().load(); } catch (e2) {}
        toast("حالت آفلاین: کتابخانه از حافظه گوشی خوانده شد");
      }
      else {
        showPage("shelf", true);
        $("#shelf").innerHTML = '<div class="empty">کتابخانه بارگذاری نشد. اتصال را بررسی کن و دوباره باز کن.</div>';
        hideSplash(); return;
      }
    }
    State.manifest = await DATA.manifest();
    showPage("shelf", true);
    buildTopics();
    bindControls();
    renderShelf();
    renderStats();
    if (!D().terms.length) {
      const refresh = () => {
        if (!D().terms.length) return setTimeout(refresh, 250);
        renderStats(); renderShelf();
      };
      setTimeout(refresh, 250);
    }
    bindTabs();
    bindSync();
    if (location.hash === "#dict") showPage("dict");
    if (location.hash === "#reading") showPage("read");
    setTimeout(hideSplash, 260);
    // best-effort background availability check
    pingFile(State.books[0]);
  }

  function hideSplash() { const s = $("#splash"); if (s) s.classList.add("hide"); }
  function renderNet() {
    const d = $("#netDot"); if (!d) return;
    d.classList.toggle("off", !navigator.onLine);
    d.title = navigator.onLine ? "متصل به اینترنت" : "آفلاین";
  }

  function renderStats() {
    const pages = State.books.reduce((a, b) => a + (b.pages || 0), 0);
    const fa = State.books.filter((b) => b.lang === "fa").length;
    const pdf = State.books.filter((b) => !!b.file).length;
    $("#stats").innerHTML =
      `<div><strong>${State.books.length}</strong>منبع</div>` +
      `<div><strong>${pdf}</strong>PDF داخل برنامه</div>` +
      `<div><strong>${pages.toLocaleString("fa-IR")}</strong>صفحه</div>` +
      `<div><strong>${D().terms.length}</strong>واژهٔ تخصصی</div>` +
      `<div><strong>${fa.toLocaleString("fa-IR")}</strong>منبع فارسی</div>`;
  }

  function buildTopics() {
    const set = new Set();
    for (const b of State.books) for (const t of (b.topics || [])) set.add(t);
    State.topics = ["همه", ...Array.from(set)];
    $("#topics").innerHTML = State.topics.map((t) =>
      `<button class="tab${t === State.filter.topic ? " on" : ""}" data-topic="${esc(t)}">${esc(t)}</button>`).join("");
    $("#topics").onclick = (e) => {
      const b = e.target.closest(".tab"); if (!b) return;
      State.filter.topic = b.dataset.topic;
      $$(".tab", $("#topics")).forEach((x) => x.classList.toggle("on", x === b));
      renderShelf();
    };
  }

  function bindControls() {
    const q = $("#q");
    q.oninput = () => { State.filter.q = q.value.trim().toLowerCase(); renderShelf(); };
    $("#langChips").onclick = (e) => {
      const b = e.target.closest(".chip"); if (!b) return;
      State.filter.lang = b.dataset.lang;
      $$(".chip", $("#langChips")).forEach((x) => x.classList.toggle("on", x === b));
      renderShelf();
    };
    $("#shelf").onclick = (e) => {
      const el = e.target.closest(".book"); if (!el) return;
      openSheet(el.dataset.id);
    };
    $("#sheet").onclick = (e) => { if (e.target.id === "sheet") closeSheet(); };
  }

  function matches(b) {
    const f = State.filter;
    if (f.topic !== "همه" && !(b.topics || []).includes(f.topic)) return false;
    if (f.lang !== "all" && b.lang !== f.lang) return false;
    if (!f.q) return true;
    const hay = [b.t, b.to, b.a, (b.tags || []).join(" "), (b.topics || []).join(" "), b.summary].join(" ").toLowerCase();
    return f.q.split(/\s+/).every((w) => hay.includes(w));
  }

  function renderShelf() {
    const list = State.books.filter(matches);
    const sh = $("#shelf");
    sh.innerHTML = list.map((b) => {
      const p = State.progress[b.id];
      const pct = p && b.pages ? Math.min(100, Math.round((p.page / b.pages) * 100)) : 0;
      const fa = b.lang === "fa";
      return `<button class="book" data-id="${esc(b.id)}">
        <div class="cv">
          <img src="${esc(b.cover)}" alt="جلد ${esc(b.t)}" loading="lazy" decoding="async">
          <div class="badges">
            <span class="bdg${fa ? " mine" : ""}">${fa ? "فارسی" : "انگلیسی"}</span>
            ${b.file ? '<span class="bdg">PDF</span>' : '<span class="bdg">لینک رسمی</span>'}
            ${pct ? '<span class="bdg">در حال خواندن</span>' : ""}
          </div>
          ${pct ? `<div class="prog"><i style="width:${pct}%"></i></div>` : ""}
        </div>
        <h3>${esc(b.t)}</h3>
        <p class="au">${esc(b.a)}</p>
      </button>`;
    }).join("");
    $("#empty").hidden = list.length > 0;
  }

  // ---------- detail sheet ----------
  function openSheet(id) {
    const b = State.books.find((x) => x.id === id); if (!b) return;
    const m = State.manifest[id];
    const p = State.progress[id];
    const saved = State.saved.includes(id);
    const mark = State.marks[id];
    const fileOk = m ? m.ok : null;
    const pages = m && m.pages ? m.pages : b.pages;
    const terms = (b.s || []).map((t) => {
      const hit = D().lookup(t);
      return hit ? `<button class="chip term-chip" data-term="${esc(t)}">${esc(t)}</button>` : "";
    }).join("");
    const previewBox = b.file
      ? `<h4>پیش‌نمایش صفحه‌ها</h4>
        <div class="prevs">${(b.previews || []).map((pv) => `<img src="${esc(pv.img)}" alt="صفحه ${pv.page}" loading="lazy">`).join("")}</div>`
      : `<h4>پیش‌نمایش صفحهٔ رسمی</h4>
        <div class="webprev"><iframe id="sdPrev" title="پیش‌نمایش ${esc(b.t)}"></iframe>
        <div class="webprev-tip">اگر سایت ناشر اجازهٔ نمایش در قاب ندهد، با دکمهٔ «مطالعه در سایت رسمی» باز می‌شود.</div></div>`;
    $("#sheetCard").innerHTML = `
      <div class="sd-hero">
        <img src="${esc(b.cover)}" alt="">
        <div>
          <h2>${esc(b.t)}</h2>
          <p class="orig">${esc(b.to)}</p>
          <p class="metaline">${esc(b.a)} · ${b.y} · ${pages ? pages.toLocaleString("fa-IR") + " صفحه" : "کتاب درسی آزاد"} · ${esc(b.src)}</p>
          <div class="tags">${(b.tags || []).map((t) => `<span>${esc(t)}</span>`).join("")}</div>
          <p class="metaline" style="margin-top:8px">${b.file ? "PDF کامل داخل همین برنامه" : "مطالعه در سایت رسمی ناشر"} · زبان متن: ${b.lang === "fa" ? "فارسی" : "انگلیسی"}</p>
        </div>
        <button class="close" id="sdClose" aria-label="بستن">✕</button>
      </div>
      <div class="actions">
        ${b.file
          ? `<button class="btn primary" id="sdRead">${p ? "ادامه مطالعه · ص " + p.page.toLocaleString("fa-IR") : "خواندن کتاب"}</button>`
          : `<button class="btn primary" id="sdSite2">مطالعه در سایت رسمی</button>`}
        <button class="btn ghost${saved ? " on" : ""}" id="sdSave">${saved ? "ذخیره شد" : "ذخیره در کتابخانه من"}</button>
        <button class="btn ghost" id="sdSite">صفحهٔ ناشر</button>
        <button class="btn ghost${mark ? " on" : ""}" id="sdMark">${mark ? "نشان‌گذاری شد" : "نشان‌گذاری صفحه"}</button>
      </div>
      <div class="sd-sec">
        <h4>دربارهٔ این منبع</h4>
        <p>${esc(b.summary)}</p>
        <h4>چرا این کتاب؟</h4>
        <p>${esc(b.why)}</p>
        ${previewBox}
        ${terms ? `<h4>اصطلاحات کلیدی (لمس کن)</h4><div class="tags" id="sdTerms">${terms}</div>` : ""}
        ${(b.toc || []).length ? `<h4>فهرست</h4><ul class="toc">${b.toc.map((t) => `<li><span>${esc(t.t)}</span><span>${t.p}</span></li>`).join("")}</ul>` : ""}
        <h4>انتشار و مجوز</h4>
        <p>${esc(b.lic)}${b.url ? ` · <a href="${esc(b.url)}" target="_blank" rel="noopener" style="color:var(--teal)">صفحهٔ رسمی ناشر</a>` : ""}</p>
      </div>`;
    $("#sheet").classList.add("open");
    $("#sdClose").onclick = closeSheet;
    if ($("#sdRead")) $("#sdRead").onclick = () => { closeSheet(); openReader(b); };
    if ($("#sdSite2")) $("#sdSite2").onclick = () => { closeSheet(); if (b.url) openWeb(b); else toast("نشانی منبع ثبت نشده"); };
    $("#sdSave").onclick = () => {
      State.saved = State.saved.includes(id) ? State.saved.filter((x) => x !== id) : [...State.saved, id];
      store.set("saved", State.saved);
      const btn = $("#sdSave");
      btn.classList.toggle("on", State.saved.includes(id));
      btn.textContent = State.saved.includes(id) ? "ذخیره شد" : "ذخیره در کتابخانه من";
    };
    const prev = $("#sdPrev");
    if (prev) {
      window.__previewFrame = prev;
      const fdoc = () => { injectDict(prev); };
      prev.onload = fdoc;
      prev.src = b.url;
      setTimeout(fdoc, 3000);
    }
    const termBox = $("#sdTerms");
    if (termBox) termBox.onclick = (ev) => {
      const btn = ev.target.closest(".term-chip"); if (!btn) return;
      const hit = D().lookup(btn.dataset.term);
      showTermBubble(btn, btn.dataset.term, hit ? hit.def : "تعریفی در واژه‌نامه پیدا نشد.");
    };
    $("#sdMark").onclick = () => {
      if (State.marks[id]) delete State.marks[id];
      else State.marks[id] = { page: (State.progress[id] && State.progress[id].page) || 1, at: Date.now() };
      store.set("marks", State.marks);
      const btn = $("#sdMark");
      btn.classList.toggle("on", !!State.marks[id]);
      btn.textContent = State.marks[id] ? "نشان‌گذاری شد" : "نشان‌گذاری صفحه";
      toast(State.marks[id] ? "نشانک ثبت شد" : "نشانک برداشته شد");
    };
    $("#sdSite").onclick = () => {
      if (!b.url) return toast("نشانی منبع ثبت نشده");
      window.open(b.url, "_blank", "noopener");
    };
  }

  function closeSheet() { $("#sheet").classList.remove("open"); window.__previewFrame = null; }

  // ---------- reader ----------
  const Reader = { b: null, page: 1, pages: 0 };
  async function pingFile(b) {
    if (!b || !b.file) return;
    try { const r = await fetch(b.file, { method: "HEAD" }); return r.ok; } catch (e) { return false; }
  }

  async function openReader(b) {
    Reader.b = b; Reader.page = (State.progress[b.id] && State.progress[b.id].page) || 1;
    const rd = $("#reader");
    rd.innerHTML = `
      <div class="rd-head">
        <button class="ibtn" id="rdBack" aria-label="بازگشت">→</button>
        <div class="rd-title">${esc(b.t)}<small>${esc(b.a)}</small></div>
        <div class="rd-tabs"><button class="rdtab on" data-tab="pdf">PDF</button><button class="rdtab" data-tab="web">نسخهٔ متنی</button><button class="rdtab" data-tab="src">صفحهٔ ناشر</button></div>
      </div>
      <div class="rd-body">
        <div class="rd-load" id="rdLoad">در حال آماده‌سازی…</div>
        <iframe id="rdFrame" title="${esc(b.t)}"></iframe>
      </div>
      <div class="rd-foot">
        <button id="rdPrev" aria-label="صفحهٔ قبل">‹</button>
        <span class="pg" id="rdPg">—</span>
        <button id="rdNext" aria-label="صفحهٔ بعد">›</button>
        <button id="rdExt" title="باز کردن فایل">⤓</button>
      </div>`;
    rd.classList.add("open");
    $("#rdBack").onclick = () => { rd.classList.remove("open"); markRecent(b.id); renderShelf(); };
    $("#rdPrev").onclick = () => { if (Reader.page > 1) setPage(Reader.page - 1, true); };
    $("#rdNext").onclick = () => { if (Reader.page < Reader.pages) setPage(Reader.page + 1, true); };
    $("#rdExt").onclick = () => window.open(b.file, "_blank", "noopener");
    let tab = "pdf";
    const tabsEl = $$(".rdtab", rd);
    const webView = () => {
      const f = $("#rdFrame");
      f.onload = () => { $("#rdLoad").style.display = "none"; };
      const src = b.read_url || b.url || "about:blank";
      $("#rdPg").textContent = /^https?:/.test(src) ? "نسخهٔ متنی در سایت ناشر" : "نسخهٔ متنی";
      if (!/^https?:/.test(src) && b.id) {
        fetch(src).then((r) => r.json()).then((j) => {
          const esc2 = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
          const parts = String(j.text || "").split("\n");
          const body = parts.map((ln, i) => {
            const t = ln.trim();
            if (!t) return "";
            if (i < 2) return '<h1 style="font-size:19px;line-height:1.75;margin:0 0 8px">' + esc2(t) + "</h1>";
            if (t.length < 60 && !/[.،؛]/.test(t)) return "<h2>" + esc2(t) + "</h2>";
            return "<p>" + esc2(t) + "</p>";
          }).join("");
          const style = 'body{margin:0;padding:18px 16px 40px;font-family:Vazirmatn,Tahoma,sans-serif;line-height:2.05;color:#1d2330;background:#fbf8f2;font-size:15px}h1{font-weight:800;margin:0 0 8px;font-size:19px;line-height:1.75}h2{font-size:16px;margin:20px 0 8px;color:#7a5a1e}p{margin:0 0 12px;text-align:justify}.dict-inline{background:rgba(232,180,90,.22);border-bottom:1.5px dotted #b8862b;cursor:pointer}#dictpop{position:fixed;z-index:9;max-width:86%;padding:10px 12px;border-radius:12px;background:#16203a;color:#f2f5fb;border:1px solid #e8b45a;font-size:13px;line-height:1.7}#dictpop b{color:#f3d192}';
          const doc = f.contentDocument || (f.contentWindow && f.contentWindow.document);
          if (doc) { doc.open(); doc.write('<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><style>' + style + '</style></head><body>' + body + '</body></html>'); doc.close(); }
          else { f.srcdoc = '<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><style>' + style + '</style></head><body>' + body + '</body></html>'; }
          const ready = () => injectDict(f);
          f.onload = ready;
          setTimeout(ready, 500);
        }).catch(() => {
          f.srcdoc = '<!doctype html><html><body style="font-family:Tahoma;padding:20px">نسخهٔ متنی این منبع در دسترس نیست.</body></html>';
        });
      } else {
        f.src = src;
        setTimeout(() => injectDict(f), 1800);
      }
    };
    const applyTab = () => {
      tabsEl.forEach((t) => t.classList.toggle("on", t.dataset.tab === tab));
      if (tab === "pdf") { setPage(Reader.page || 1, false); }
      else if (tab === "src") {
        const f = $("#rdFrame");
        f.onload = () => { $("#rdLoad").style.display = "none"; };
        f.removeAttribute("srcdoc");
        f.src = b.srcfile || b.url || "about:blank";
        $("#rdPg").textContent = "فایل رسمی از سرور ناشر";
      }
      else webView();
    };
    tabsEl.forEach((t) => { t.onclick = () => { tab = t.dataset.tab; applyTab(); }; });
    $("#rdBack").onclick = () => { rd.classList.remove("open"); markRecent(b.id); renderShelf(); };
    $("#rdPrev").onclick = () => { if (Reader.page > 1) setPage(Reader.page - 1, true); };
    $("#rdNext").onclick = () => { if (Reader.page < Reader.pages) setPage(Reader.page + 1, true); };
    $("#rdExt").onclick = () => window.open(b.file, "_blank", "noopener");

    if (!b.file) { $("#rdLoad").textContent = "این منبع نسخهٔ الکترونیکی ندارد."; $("#rdLoad").style.display = "none"; return; }
    // availability
    const ok = await pingFile(b);
    if (!ok) {
      const l = $("#rdLoad"); l.classList.add("err");
      l.innerHTML = `فایل این کتاب روی سرور نیست.<br>می‌توانی نسخهٔ اصلی را در سایت ناشر ببینی.`;
      return;
    }
    Reader.pages = b.pages || 0;
    setPage(Reader.page, false);
    $$(".rdtab", rd).forEach((t) => t.classList.toggle("on", t.dataset.tab === "pdf"));
  }

  async function openWeb(b) {
    if (!b.url) return toast("نشانی منبع ثبت نشده");
    const rd = $("#reader");
    Reader.b = b; Reader.pages = 0;
    rd.innerHTML = `
      <div class="rd-head">
        <button class="ibtn" id="rdBack" aria-label="بازگشت">→</button>
        <div class="rd-title">${esc(b.t)}<small>نسخهٔ رسمی ناشر</small></div>
        <button class="ibtn" id="rdExt2" title="باز کردن در مرورگر">⤓</button>
      </div>
      <div class="rd-body">
        <div class="rd-load" id="rdLoad">در حال باز کردن صفحهٔ ناشر…</div>
        <iframe id="rdFrame" title="${esc(b.t)}" referrerpolicy="no-referrer"></iframe>
      </div>
      <div class="rd-foot"><span class="pg">همین نسخه، از سایت رسمی ${esc(b.src)} — برای دانلود PDF از دکمهٔ ⤓ استفاده کن</span></div>`;
    rd.classList.add("open");
    const f = $("#rdFrame");
    f.onload = () => { $("#rdLoad").style.display = "none"; };
    f.src = b.url;
    $("#rdBack").onclick = () => { rd.classList.remove("open"); markRecent(b.id); renderShelf(); };
    $("#rdExt2").onclick = () => window.open(b.url, "_blank", "noopener");
  }

  function setPage(p, live) {
    const b = Reader.b;
    const f = $("#rdFrame");
    f.src = b.file + "#page=" + p + "&view=FitH&toolbar=0&navpanes=0&zoom=page-width";
    f.onload = () => { $("#rdLoad").style.display = "none"; };
    Reader.page = p;
    $("#rdPg").textContent = "صفحهٔ " + p.toLocaleString("fa-IR") + (Reader.pages ? " از " + Reader.pages.toLocaleString("fa-IR") : "");
    State.progress[b.id] = { page: p, at: Date.now() };
    store.set("progress", State.progress);
    if (live) injectDict(f);
    else setTimeout(() => injectDict(f), 1200);
  }

  // Inline dictionary inside the PDF document itself. Works when the browser renders
  // the PDF as HTML (mobile/Chrome pdf.js); if the PDF renders in an opaque plugin,
  // Dictionary.attach reports {blocked:true} and the reader falls back to the term list.
  function injectDict(frame) {
    const D = window.Dictionary;
    if (!D) return;
    D.attach(frame, () => {});
  }

  function showDictPop(terms, b) {
    closePop();
    const pop = document.createElement("div");
    pop.className = "dictpop"; pop.id = "dictpop";
    const uniq = [];
    const seen = new Set();
    for (const t of terms) { if (!seen.has(t.term)) { seen.add(t.term); uniq.push(t); } }
    pop.innerHTML = `<div style="font-weight:700;margin-bottom:6px;color:var(--gold)">واژه‌های کلیدی این منبع (${uniq.length.toLocaleString("fa-IR")})</div>` +
      (uniq.length ? uniq.slice(0, 12).map((t) => `<div style="margin:4px 0"><b class="ltr">${esc(t.term)}</b> — ${esc(t.def)}</div>`).join("")
        : "واژهٔ تخصصی پیدا نشد.");
    document.body.appendChild(pop);
    pop.style.top = "88px"; pop.style.right = "14px"; pop.style.left = "auto";
    pop.onclick = closePop;
  }
  function closePop() { const p = $("#dictpop"); if (p) p.remove(); }

  if (window.Dictionary) {
    window.Dictionary.hook = (w, rect, hit) => {
      try {
        const btn = document.createElement("button");
        btn.style.cssText = "position:fixed;right:8px;top:" + Math.round(Math.min(innerHeight - 120, Math.max(70, rect.bottom))) + "px;z-index:70;opacity:0;pointer-events:none";
        document.body.appendChild(btn);
        showTermBubble(btn, hit.term, hit.def);
        btn.remove();
        return true;
      } catch (e) { return false; }
    };
  }

  function showTermBubble(anchor, term, def) {
    closePop();
    const pop = document.createElement("div");
    pop.className = "dictpop"; pop.id = "dictpop";
    pop.innerHTML = `<b class="ltr">${esc(term)}</b><div>${esc(def)}</div>`;
    document.body.appendChild(pop);
    const r = anchor.getBoundingClientRect();
    const top = Math.min(window.innerHeight - pop.offsetHeight - 12, r.bottom + 8);
    pop.style.top = top + "px";
    pop.style.right = Math.max(10, window.innerWidth - r.right) + "px";
    pop.style.left = "auto";
    setTimeout(() => { pop.onclick = closePop; }, 0);
  }

  function markRecent(id) {
    State.recent = [id, ...State.recent.filter((x) => x !== id)].slice(0, 20);
    store.set("recent", State.recent);
  }

  // ---------- tab bar & pages ----------
  function bindTabs() {
    $$(".tabbar .tb").forEach((b) => {
      b.onclick = () => {
        const v = b.dataset.view;
        $$(".tabbar .tb").forEach((x) => x.classList.toggle("on", x === b));
        showPage(v);
      };
    });
  }

  function showPage(v, silent) {
    State.view = v;
    const view = $("#view");
    if (v === "shelf") {
      view.innerHTML = window.Views.shelfHTML();
      buildTopics(); bindControls(); renderShelf(); renderStats();
    } else if (v === "read") {
      renderReading(view);
    } else if (v === "dict") {
      renderDictPage(view);
    } else if (v === "paths") {
      renderPaths(view);
    } else {
      renderAbout(view);
    }
    $$(".tabbar .tb").forEach((x) => x.classList.toggle("on", x.dataset.view === v));
    if (!silent) window.scrollTo({ top: 0, behavior: "smooth" });
    try { history.replaceState(null, "", v === "shelf" ? location.pathname : "#" + v); } catch (e) {}
  }

  function renderReading(wrap) {
    const items = State.books
      .map((b) => ({ b, p: State.progress[b.id] }))
      .filter((x) => x.p || State.saved.includes(x.b.id))
      .sort((a, z) => ((z.p && z.p.at) || 0) - ((a.p && a.p.at) || 0));
    wrap.innerHTML = `<div class="page"><h2>در حال خواندن</h2><p class="lead">کتاب‌هایی که باز کرده‌ای یا ذخیره کرده‌ای، همراه با درصد پیشرفت.</p>
      ${items.length ? items.map(({ b, p }) => {
        const pct = p && b.pages ? Math.min(100, Math.round((p.page / b.pages) * 100)) : 0;
        return `<div class="rrow" data-id="${esc(b.id)}"><img src="${esc(b.cover)}" alt=""><div class="rt">
          <b>${esc(b.t)}</b><small>${p ? "تا صفحهٔ " + p.page.toLocaleString("fa-IR") + " · " + pct + "٪" : "ذخیره‌شده"}</small>
          <div class="rbar"><i style="width:${pct}%"></i></div></div><button class="btn" style="flex:0 0 auto;min-width:auto;padding:9px 14px">${p ? "ادامه" : "باز کن"}</button></div>`;
      }).join("") : '<div class="empty">هنوز کتابی را باز نکرده‌ای. از قفسه یکی را انتخاب کن.</div>'}
    </div>`;
    wrap.onclick = (e) => {
      const r = e.target.closest(".rrow"); if (!r) return;
      const b = State.books.find((x) => x.id === r.dataset.id); if (b) openReader(b);
    };
  }

  function renderDictPage(wrap) {
    const terms = Dict.terms.map((t) => ({ t, d: Dict.lookup(t).def })).sort((a, b) => a.t.localeCompare(b.t, "en"));
    wrap.innerHTML = `<div class="page"><h2>واژه‌نامهٔ فناوری اطلاعات و امنیت</h2>
      <p class="lead">${terms.length.toLocaleString("fa-IR")} اصطلاح انگلیسی با ترجمه و توضیح فارسی. در متن PDF هم با لمس هر واژه باز می‌شود.</p>
      <input class="dictsearch" id="dq" placeholder="واژه را بنویس؛ مثلاً TLS یا امنیت">
      <div id="dlist">${terms.map((x) => `<dl class="term" data-k="${esc((x.t + " " + x.d).toLowerCase())}"><dt>${esc(x.t)}</dt><dd>${esc(x.d)}</dd></dl>`).join("")}</div></div>`;
    $("#dq").oninput = () => {
      const q = $("#dq").value.trim().toLowerCase();
      $$("#dlist .term").forEach((el) => { el.style.display = !q || el.dataset.k.includes(q) ? "" : "none"; });
    };
  }

  const READING = { cache: null };
  async function renderPaths(wrap) {
    wrap.innerHTML = `<div class="page"><h2>مسیرهای مطالعه</h2><p class="lead">ترتیب پیشنهادی، از پایه تا تخصصی. هر قدم یا PDF داخل قفسه است یا لینک رسمی ناشر.</p><div id="pathList"><div class="empty">در حال خواندن مسیرها…</div></div></div>`;
    let data = READING.cache;
    if (!data) {
      try {
        const r = await fetch(window.App.DATA.base() + "data/reading.json?v=" + (window.__ASSET_VER__ || 1), { cache: "no-store" });
        data = await r.json(); READING.cache = data;
      } catch (e) { $("#pathList").innerHTML = '<div class="empty">مسیرها بارگذاری نشد.</div>'; return; }
    }
    $("#pathList").innerHTML = (data.paths || []).map((p, i) => `
      <section class="pathcard">
        <h3>${esc(p.name)}</h3>
        <ol>${p.steps.map((s) => `<li><a href="${esc(s[1])}" target="_blank" rel="noopener">${esc(s[0])}</a></li>`).join("")}</ol>
      </section>`).join("") +
      `<h3 style="margin-top:22px">منابع تکمیلی که باید از ناشر بگیری</h3>
       <p class="lead">این‌ها کتاب تجاری یا سند پلتفرمی‌اند؛ نسخهٔ رسمی‌شان را از همین لینک بردار.</p>` +
      (data.reading || []).map((r) => `<a class="linkrow" href="${esc(r.url)}" target="_blank" rel="noopener">
        <span><b>${esc(r.n)}</b><small>${esc(r.t)} — ${esc(r.a)}</small></span>
        <span class="lmeta">${esc(r.lang)} · ${esc(r.note)}</span></a>`).join("");
  }

  function renderAbout(wrap) {
    wrap.innerHTML = `<div class="page about"><h2>دربارهٔ کتابخانه</h2>
      <p>این کتابخانه، منابع رشتهٔ <b>فناوری اطلاعات</b> و حوزهٔ <b>امنیت ملی</b> را یک‌جا جمع می‌کند؛ کتاب‌های مرجع و اسناد رسمی که نسخهٔ کاملشان به‌صورت قانونی و آزاد منتشر شده است.</p>
      <ul>
        <li>هر منبع با توضیح فارسی و واژه‌نامهٔ تخصصی ارائه می‌شود؛ متن اصلی همان است که ناشر منتشر کرده (انگلیسی یا فارسی).</li>
        <li>برای منابع فارسی، تب «نسخهٔ متنی» متن کامل فارسی را داخل خودِ برنامه نشان می‌دهد و هر اصطلاح لاتین با یک لمس ترجمه می‌شود.</li>
        <li>فایل‌ها از منبع رسمی ناشر (NIST، ENISA، CyBOK، NCSC، مرکز پژوهش‌های مجلس) گرفته شده‌اند و مجوز هرکدام در صفحهٔ همان کتاب آمده است.</li>
        <li>پیشرفت مطالعه روی همین دستگاه ذخیره می‌شود و هنگام بازگشت ادامه پیدا می‌کند.</li>
        <li>«همگام‌سازی» فهرست منابع را از سرور کتابخانه به‌روز می‌کند.</li>
      </ul>
      <p style="color:var(--muted);font-size:12px">برای دانلود فایل یا نمایش PDF داخل مرورگر، اتصال اینترنت لازم است؛ محتوای مطالعه‌شده تا حد امکان از حافظه خوانده می‌شود.</p>
    </div>`;
  }

  // ---------- sync ----------
  function bindSync() {
    const btn = $("#btnSync");
    btn.onclick = async () => {
      if (!navigator.onLine) return toast("برای همگام‌سازی اتصال لازم است");
      btn.classList.add("busy");
      try {
        const books = await DATA.sync();
        State.books = books;
        store.set("books.cache", books);
        State.manifest = await DATA.manifest();
        buildTopics(); renderShelf(); renderStats();
        toast("کتابخانه با سرور همگام شد");
      } catch (e) {
        toast("همگام‌سازی انجام نشد؛ فهرست فعلی حفظ شد");
      } finally { btn.classList.remove("busy"); }
    };
  }

  window.UI = { init, openReader, openSheet, toast, showPage };
})();
