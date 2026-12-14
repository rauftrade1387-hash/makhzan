// dictionary.js — inline glossary engine for pages the reader can reach (same-origin HTML/MOBI/EPUB)
// Tapping a highlighted term shows its Persian translation in a bubble. PDFs opened by the
// browser's own plugin are opaque cross-origin documents, so attach() reports that and the
// UI falls back to the reader's term list.
(function () {
  const Dict = window.Dict;
  function offlineDict() {
    try {
      const raw = JSON.parse(localStorage.getItem("fsl.dict.cache") || "null");
      if (!raw || typeof raw !== "object") return 0;
      if (!Dict.terms.length) Dict.set(raw);
      return Dict.terms.length;
    } catch (e) { return 0; }
  }
  const MAX = 600;

  function sameOrigin(w) {
    try { return w.location.origin === location.origin; } catch (e) { return false; }
  }

  function popupHook(w, frame, rect, hit) {
    // The reader converts these hits into its own bubble in a later pass.
    if (Dictionary.hook && Dictionary.hook(w, rect, hit)) return;
    popup(w, rect, hit);
  }

  function popup(w, rect, hit) {
    const doc = document;
    let el = doc.getElementById("inline-dict-pop");
    if (!el) {
      el = doc.createElement("div");
      el.id = "inline-dict-pop";
      el.className = "dictpop";
      el.onclick = () => el.remove();
      doc.body.appendChild(el);
    }
    el.innerHTML = `<b class="ltr">${hit.term}</b><div>${hit.def}</div>`;
    const top = Math.max(70, Math.min(rect.top + window.scrollY - 8, window.innerHeight + window.scrollY - 180));
    el.style.top = top + "px";
    el.style.right = Math.max(10, window.innerWidth - rect.right - window.scrollX) + "px";
    el.style.left = "auto";
    el.style.animation = "pop .16s ease";
  }

  function attach(frame, done) {
    let n = 0;
    if (!Dict || !Dict.re) { done(0, "no-dict"); return; }
    try {
      const w = frame.contentWindow;
      const d = w && w.document;
      if (!d || !d.body || !sameOrigin(w)) throw new Error("opaque");
      // Build text nodes list, skip already-wrapped ones
      const walker = w.document.createTreeWalker(d.body, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          const p = node.parentElement;
          if (!p) return NodeFilter.FILTER_REJECT;
          const tag = p.tagName.toLowerCase();
          if (["script", "style", "noscript", "textarea", "title", "option"].includes(tag)) return NodeFilter.FILTER_REJECT;
          if (p.closest(".dict-inline") || p.closest(".dictpop")) return NodeFilter.FILTER_REJECT;
          return node.nodeValue && node.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
        }
      });
      const nodes = [];
      let node;
      while ((node = walker.nextNode()) && nodes.length < 6000) nodes.push(node);
      const hits = [];
      for (const tn of nodes) {
        for (const h of Dict.inspect(tn.nodeValue)) hits.push({ tn, ...h });
        if (hits.length > MAX) break;
      }
      // group by text node, replace last-to-first
      const byNode = new Map();
      for (const h of hits) {
        if (!byNode.has(h.tn)) byNode.set(h.tn, []);
        byNode.get(h.tn).push(h);
      }
      // Re-validate against the live document text so offsets line up
      for (const [tn, list] of byNode) {
        const text = tn.nodeValue;
        const frag = w.document.createDocumentFragment();
        let last = 0;
        for (const h of list.sort((a, b) => a.at - b.at)) {
          if (h.at < last) continue;
          const word = text.slice(h.at, h.at + h.len);
          if (!Dict.lookup(word)) continue;
          if (h.at > last) frag.appendChild(w.document.createTextNode(text.slice(last, h.at)));
          const sp = w.document.createElement("span");
          sp.className = "dict-inline";
          sp.textContent = word;
          sp.style.cssText = "border-bottom:1.5px dotted #c8912f;cursor:pointer;background:rgba(232,180,90,.13);border-radius:2px";
          sp.addEventListener("click", (ev) => {
            ev.preventDefault(); ev.stopPropagation();
            if (window.__previewFrame && frame === window.__previewFrame) return;
            popupHook(w, frame, sp.getBoundingClientRect(), h);
          });
          frag.appendChild(sp);
          last = h.at + h.len;
          n++;
        }
        if (last < text.length) frag.appendChild(w.document.createTextNode(text.slice(last)));
        if (last > 0) tn.parentNode.replaceChild(frag, tn);
      }
      done(n);
    } catch (e) {
      done(0, "blocked");
    }
  }

  window.Dictionary = { attach, offlineDict };
})();
