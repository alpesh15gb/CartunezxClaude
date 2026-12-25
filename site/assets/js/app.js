/* Cartunez site behaviour: header, menu, cart drawer, add-to-cart, shop filters, product page,
   services tabs, open-now, reveals, the studio hero and image sequences. Pages work without it. */
(function () {
  document.documentElement.classList.remove("no-js");
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const Cart = window.CTZCart, CAT = window.CTZ_CATALOG || { products: [] }, ROOT = document.documentElement.dataset.root || "", IX = document.documentElement.dataset.ix || "";
  const ICO = { plus: '<svg class="ico" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>', check: '<svg class="ico" viewBox="0 0 24 24"><path d="m5 12 5 5 9-10"/></svg>' };

  /* header: solid once scrolled, hides on the way down, back on the way up */
  const hd = $(".hd");
  if (hd) {
    let last = scrollY;
    const onS = () => { const y = scrollY; hd.classList.toggle("solid", y > 24 || !hd.dataset.over); hd.classList.toggle("hide", y > 400 && y > last + 4 && !document.body.classList.contains("lock")); if (y < last - 4) hd.classList.remove("hide"); last = y; };
    addEventListener("scroll", onS, { passive: true }); onS();
  }

  /* sheets: menu (left) and cart (right) */
  let lastFocus = null;
  function openSheet(id) { const s = $("#" + id); if (!s) return; lastFocus = document.activeElement; s.classList.add("open"); s.setAttribute("aria-hidden", "false"); document.body.classList.add("lock"); setTimeout(() => { const f = $("button,a,input", s.querySelector(".panel")); f && f.focus(); }, 60); }
  function closeSheet(s) { s.classList.remove("open"); s.setAttribute("aria-hidden", "true"); document.body.classList.remove("lock"); lastFocus && lastFocus.focus && lastFocus.focus(); }
  $$("[data-open]").forEach(b => b.addEventListener("click", e => { e.preventDefault(); openSheet(b.dataset.open); }));
  $$(".sheet").forEach(s => { s.addEventListener("click", e => { if (e.target.matches(".scrim,[data-close]") || e.target.closest("[data-close]")) closeSheet(s); }); });
  addEventListener("keydown", e => { if (e.key === "Escape") $$(".sheet.open").forEach(closeSheet); });

  /* toast */
  let tt; function toast(html) { let t = $(".toast"); if (!t) { t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); document.body.appendChild(t); } t.innerHTML = html; t.classList.add("on"); clearTimeout(tt); tt = setTimeout(() => t.classList.remove("on"), 3200); }

  /* cart rendering: badge, drawer, cart page and checkout summary share one renderer */
  const line = ({ p, q }, small) => `<div class="ci"><a href="${ROOT}${p.url}"><img src="${ROOT}${p.img}" alt="" loading="lazy" width="72" height="72"></a><div class="n"><a href="${ROOT}${p.url}">${esc(p.name)}</a><small>${esc(p.sku)}${p.brand ? " · " + esc(p.brand) : ""}</small>${small ? `<small>Qty ${q}</small>` : `<div class="qty"><button data-q="${p.id}" data-d="-1" aria-label="One less">−</button><span>${q}</span><button data-q="${p.id}" data-d="1" aria-label="One more">+</button></div>`}</div><div class="price">${Cart.inr(p.price * q)}</div></div>`;
  function render() {
    const n = Cart.count();
    $$(".badge[data-cart]").forEach(b => { b.textContent = n; b.classList.toggle("on", n > 0); });
    const items = Cart.items();
    $$("[data-cart-list]").forEach(el => {
      const small = el.dataset.cartList === "summary";
      el.innerHTML = items.length ? items.map(x => line(x, small)).join("") : `<div class="empty"><p>Your cart is empty.</p><a class="btn k" href="${ROOT}shop/${IX}">Browse the shop</a></div>`;
    });
    $$("[data-cart-total]").forEach(el => el.textContent = Cart.inr(Cart.subtotal()));
    $$("[data-cart-count]").forEach(el => el.textContent = n === 1 ? "1 item" : n + " items");
    $$("[data-cart-foot]").forEach(el => el.hidden = !items.length);
    $$("[data-wa-cart]").forEach(a => a.href = Cart.whatsappUrl());
    $$(".add[data-add]").forEach(b => { const on = Cart.qty(b.dataset.add) > 0; b.classList.toggle("done", on); b.innerHTML = on ? ICO.check : ICO.plus; b.setAttribute("aria-label", on ? "In your cart, add one more" : "Add to cart"); });
  }
  Cart.on(render);
  document.addEventListener("click", e => {
    const a = e.target.closest("[data-add]");
    if (a) { e.preventDefault(); const q = +(a.dataset.qtyFrom ? $(a.dataset.qtyFrom).textContent : 1) || 1; Cart.add(a.dataset.add, q); const p = Cart.byId[a.dataset.add]; toast(`Added ${esc(p.name.length > 38 ? p.name.slice(0, 36) + "…" : p.name)} <a href="#" data-open-cart>View cart</a>`); return; }
    const q = e.target.closest("[data-q]");
    if (q) { Cart.set(q.dataset.q, Cart.qty(q.dataset.q) + +q.dataset.d); return; }
    if (e.target.closest("[data-open-cart]")) { e.preventDefault(); openSheet("cart"); }
  });

  /* product page quantity stepper */
  const pq = $("#pdpQty");
  if (pq) $$("[data-pq]").forEach(b => b.addEventListener("click", () => { pq.textContent = Math.max(1, Math.min(20, +pq.textContent + +b.dataset.pq)); }));

  /* reveal on scroll */
  if ("IntersectionObserver" in window && !reduce) {
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { rootMargin: "0px 0px -4% 0px" });
    $$(".rv").forEach(el => io.observe(el));
  } else $$(".rv").forEach(el => el.classList.add("in"));

  /* open now, in Secunderabad time */
  $$("[data-open-now]").forEach(el => {
    const now = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" })), d = now.getDay(), m = now.getHours() * 60 + now.getMinutes();
    const [o, c] = d === 0 ? [690, 1080] : [660, 1320], open = m >= o && m < c;
    el.classList.toggle("yes", open);
    el.querySelector("span").textContent = open ? "Open now" : "Closed now · opens " + (m < o ? "today" : "tomorrow") + " at " + (d === 6 && m >= c ? "11:30 AM" : m < o && d === 0 ? "11:30 AM" : "11 AM");
    const row = $(`[data-day="${d}"]`); row && row.classList.add("today");
  });

  /* tabs */
  $$("[data-tabs]").forEach(t => {
    const bs = $$("[data-tab]", t), ps = $$(`[data-pane]`, t.closest("[data-tabset]") || document);
    bs.forEach(b => b.addEventListener("click", () => { bs.forEach(x => x.setAttribute("aria-pressed", x === b)); ps.forEach(p => p.classList.toggle("on", p.dataset.pane === b.dataset.tab)); }));
  });

  /* shop by car */
  const mk = $("#pickMake"), md = $("#pickModel");
  if (mk && md && window.CTZ_CARS) {
    const fill = () => { const list = window.CTZ_CARS[mk.value] || []; md.innerHTML = `<option value="">${list.length ? "Any model" : "Pick a make first"}</option>` + list.map(m => `<option>${esc(m)}</option>`).join(""); };
    mk.addEventListener("change", fill); fill();
    $("#pickGo") && $("#pickGo").addEventListener("click", e => { e.preventDefault(); const car = md.value ? mk.value + " " + md.value : mk.value; location.href = ROOT + "shop/" + IX + (car ? "?car=" + encodeURIComponent(car) : ""); });
  }

  /* shop filters: the page is pre-rendered; this only hides and sorts cards */
  const shop = $("[data-shopgrid]");
  if (shop) {
    const cards = $$(".pc", shop), grid = $(".grid", shop), qs = new URLSearchParams(location.search);
    const F = { q: qs.get("q") || "", car: qs.get("car") || "", brand: qs.get("brand") || "", max: +qs.get("max") || 0, sort: qs.get("sort") || "featured" };
    const fits = (fit, car) => !car || !fit || fit.split("|").some(f => f[0] === "@" ? car.startsWith(f.slice(1) + " ") || car === f.slice(1) : f === car || f.startsWith(car + " "));
    const ctl = { q: $("#fQ"), car: $("#fCar"), brand: $("#fBrand"), max: $("#fMax"), sort: $("#fSort") };
    Object.entries(ctl).forEach(([k, el]) => { if (!el) return; el.value = F[k] || (k === "sort" ? "featured" : ""); el.addEventListener(k === "q" ? "input" : "change", () => { F[k] = k === "max" ? +el.value : el.value; apply(true); }); });
    function apply(push) {
      const words = F.q.toLowerCase().split(/\s+/).filter(Boolean); let n = 0;
      cards.forEach(c => { const ok = words.every(w => c.dataset.hay.includes(w)) && fits(c.dataset.fit, F.car) && (!F.brand || c.dataset.brand === F.brand) && (!F.max || +c.dataset.price <= F.max); c.hidden = !ok; if (ok) n++; });
      const sorted = [...cards].sort((a, b) => F.sort === "low" ? a.dataset.price - b.dataset.price : F.sort === "high" ? b.dataset.price - a.dataset.price : F.sort === "name" ? a.dataset.name.localeCompare(b.dataset.name) : a.dataset.i - b.dataset.i);
      sorted.forEach(c => grid.appendChild(c));
      $("#fCount").textContent = n === 1 ? "1 part" : n + " parts"; $(".none", shop).hidden = n > 0;
      if (push) { const u = new URLSearchParams(); Object.entries(F).forEach(([k, v]) => { if (v && !(k === "sort" && v === "featured")) u.set(k, v); }); history.replaceState(null, "", location.pathname + (u.toString() ? "?" + u : "")); }
    }
    apply(false);
    $("#fToggle") && $("#fToggle").addEventListener("click", () => $(".filters").classList.toggle("open"));
    $("#fDone") && $("#fDone").addEventListener("click", () => $(".filters").classList.remove("open"));
    $("#fClear") && $("#fClear").addEventListener("click", () => { Object.keys(F).forEach(k => F[k] = k === "sort" ? "featured" : k === "max" ? 0 : ""); Object.entries(ctl).forEach(([k, el]) => el && (el.value = F[k] || (k === "sort" ? "featured" : ""))); apply(true); });
  }

  /* studio hero: three.js car, scroll turns it, the picker flies the camera to a view */
  const hero = $(".hero[data-hero]");
  if (hero) {
    const host = $(".gl", hero), still = /still/.test(location.hash);
    const mountIt = () => {
      const h = window.CartunezHero.mount(host, { style: hero.dataset.hero, still, model: ROOT + "assets/models/car.glb" });
      const heads = $$("[data-head]", hero), dots = $$(".dots i", hero), segs = $$(".seg button", hero);
      let picked = null;
      const onS = () => {
        const r = hero.getBoundingClientRect(), span = hero.offsetHeight - innerHeight, p = Math.max(0, Math.min(1, -r.top / Math.max(1, span)));
        h.setProgress(p); hero.style.setProperty("--hp", p.toFixed(4));
        dots.forEach((d, i) => d.classList.toggle("on", p >= i / dots.length && p < (i + 1) / dots.length + (i === dots.length - 1 ? 1 : 0)));
        if (picked && p > 0.04) { picked = null; h.clearView(); segs.forEach(s => s.setAttribute("aria-pressed", "false")); heads.forEach(x => x.hidden = x.dataset.head !== "default"); }
      };
      addEventListener("scroll", onS, { passive: true }); onS();
      segs.forEach(b => b.addEventListener("click", () => {
        const v = b.dataset.view, same = picked === v;
        picked = same ? null : v;
        segs.forEach(s => s.setAttribute("aria-pressed", String(!same && s === b)));
        heads.forEach(x => x.hidden = x.dataset.head !== (picked || "default"));
        same ? h.clearView() : h.setView(v);
      }));
    };
    /* load the 3D scene (three.js, about 600 KB) only after the page has painted; the poster stands in until then */
    if (reduce || /lite/.test(location.hash)) host.remove();
    else {
      const load = () => { const s = document.createElement("script"); s.src = ROOT + "assets/js/hero3d.js"; s.onload = mountIt; document.head.appendChild(s); };
      "requestIdleCallback" in window ? requestIdleCallback(load, { timeout: 1500 }) : setTimeout(load, 300);
    }
  }

  /* image sequences */
  if (window.CartunezSeq) $$("[data-seq]").forEach(el => {
    const s = window.CartunezSeq.mount(el), notes = $$("[data-note]", el), bar = $(".bar", el);
    s.on(p => { notes.forEach(n => { const [a, b] = n.dataset.note.split(",").map(Number); n.classList.toggle("on", p >= a && p < b); }); bar && bar.style.setProperty("--sp", p.toFixed(3)); });
  });

  window.CTZUI = { toast, openSheet };
})();
