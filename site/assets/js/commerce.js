/* Cartunez commerce: the cart, and how an order leaves the site.

   Two modes, chosen by assets/js/config.js:
   - "whatsapp" (default): the cart is kept in this browser and the order is sent to the shop on WhatsApp.
     Nothing is paid on the site; the shop replies to confirm stock, fit, price and a fitting slot.
   - "medusa": the cart lives in a Medusa v2 backend. Prices and stock come from Medusa, and checkout
     takes the customer's details, a delivery or fitting option and payment through Medusa's payment provider.

   Medusa setup (see README): every variant's SKU must equal the site SKU (CT-xxxxxxxx), the store needs an
   INR region, a publishable API key tied to a sales channel, at least one shipping option (for example
   "Fit at our bay" at ₹0 and "Deliver to me"), and a payment provider such as Razorpay or manual. */
(function () {
  const C = window.CTZ_CONFIG || {};
  const CAT = window.CTZ_CATALOG || { products: [] };
  const byId = Object.fromEntries(CAT.products.map(p => [p.id, p]));
  const bySku = Object.fromEntries(CAT.products.map(p => [p.sku, p]));
  const KEY = "cartunez-cart-v3";
  const r2 = n => Math.round(n * 100) / 100;
  const inr = n => "₹" + Number(n).toLocaleString("en-IN", Number.isInteger(n) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  /* ---------- local cart (always kept, also used as the mirror in Medusa mode) ---------- */
  let lines = {};
  try { lines = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { lines = {}; }
  Object.keys(lines).forEach(id => { if (!byId[id]) delete lines[id]; });
  const subs = new Set();
  const emit = () => { try { localStorage.setItem(KEY, JSON.stringify(lines)); } catch (e) {} subs.forEach(f => f(Cart)); };

  const Cart = {
    mode: "whatsapp",
    inr, byId,
    items() { return Object.entries(lines).map(([id, q]) => ({ p: byId[id], q })).filter(x => x.p); },
    count() { return Object.values(lines).reduce((a, b) => a + b, 0); },
    subtotal() { return r2(this.items().reduce((s, x) => s + (x.p.price || 0) * x.q, 0)); },
    qty(id) { return lines[id] || 0; },
    async add(id, q = 1) { if (!byId[id]) return; lines[id] = Math.min(20, (lines[id] || 0) + q); emit(); if (this.mode === "medusa") await M.sync().catch(warn); },
    async set(id, q) { if (q <= 0) delete lines[id]; else lines[id] = Math.min(20, q); emit(); if (this.mode === "medusa") await M.sync().catch(warn); },
    clear() { lines = {}; emit(); },
    on(f) { subs.add(f); f(Cart); return () => subs.delete(f); },
    /* WhatsApp order text, written as the customer's own message */
    whatsappText(extra = {}) {
      const L = this.items().map(({ p, q }) => `• ${q} × ${p.name} (${p.sku})${p.price ? " " + inr(p.price * q) : ""}`);
      const t = ["Hi Cartunez, I'd like to order:", ...L, "", `Total shown on the site: ${inr(this.subtotal())}`];
      if (extra.car) t.push(`Car: ${extra.car}`);
      if (extra.mode) t.push(extra.mode === "fit" ? "I'd like it fitted at your bay." : "Please deliver it to me.");
      if (extra.name) t.push(`Name: ${extra.name}`);
      if (extra.address) t.push(`Address: ${extra.address}`);
      if (extra.note) t.push(`Note: ${extra.note}`);
      t.push("", "Please confirm stock, fit and the final price.");
      return t.join("\n");
    },
    whatsappUrl(extra) { return `https://wa.me/${C.whatsapp || "919949695030"}?text=${encodeURIComponent(this.whatsappText(extra))}`; }
  };
  const warn = e => { console.warn("[cartunez] medusa:", e && e.message ? e.message : e); };

  /* ---------- Medusa v2 Store API ---------- */
  const M = {
    ready: false, region: null, cartId: null, variants: {},
    api(path, body, method) {
      const base = C.medusa.url.replace(/\/$/, "");
      return fetch(base + path, {
        method: method || (body ? "POST" : "GET"), credentials: "include",
        headers: { "content-type": "application/json", "x-publishable-api-key": C.medusa.key },
        body: body ? JSON.stringify(body) : undefined
      }).then(r => r.json().catch(() => ({})).then(j => r.ok ? j : Promise.reject(new Error(j.message || "HTTP " + r.status))));
    },
    async boot() {
      const { regions } = await this.api("/store/regions");
      this.region = regions.find(r => r.id === C.medusa.region) || regions.find(r => r.currency_code === "inr") || regions[0];
      if (!this.region) throw new Error("no region in Medusa");
      for (let off = 0, n = 1; off < n;) {
        const d = await this.api(`/store/products?region_id=${this.region.id}&limit=100&offset=${off}&fields=id,handle,title,*variants,*variants.calculated_price,+variants.inventory_quantity`);
        (d.products || []).forEach(pr => (pr.variants || []).forEach(v => {
          if (!v.sku) return;
          this.variants[v.sku] = { id: v.id, price: v.calculated_price ? v.calculated_price.calculated_amount : null, stock: v.inventory_quantity, manage: v.manage_inventory };
        }));
        n = d.count || 0; off += (d.products || []).length; if (!(d.products || []).length) break;
      }
      let live = 0;
      CAT.products.forEach(p => { const v = this.variants[p.sku]; p.online = !!v; if (v) { live++; if (v.price != null) p.price = v.price; p.inStock = !v.manage || v.stock == null || v.stock > 0; } });
      if (!live) throw new Error("no site SKUs found in Medusa");
      this.cartId = localStorage.getItem("cartunez-medusa-cart");
      this.ready = true; Cart.mode = "medusa"; emit();
      document.documentElement.dataset.shop = "medusa";
    },
    async cart() {
      if (this.cartId) { try { const { cart } = await this.api(`/store/carts/${this.cartId}`); if (cart && !cart.completed_at) return cart; } catch (e) {} }
      const { cart } = await this.api("/store/carts", { region_id: this.region.id });
      this.cartId = cart.id; localStorage.setItem("cartunez-medusa-cart", cart.id); return cart;
    },
    /* make the Medusa cart match the local one */
    async sync() {
      if (!this.ready) return;
      let cart = await this.cart();
      const want = {}; Cart.items().forEach(({ p, q }) => { const v = this.variants[p.sku]; if (v) want[v.id] = q; });
      for (const li of cart.items || []) {
        const q = want[li.variant_id];
        if (!q) await this.api(`/store/carts/${cart.id}/line-items/${li.id}`, null, "DELETE");
        else if (q !== li.quantity) await this.api(`/store/carts/${cart.id}/line-items/${li.id}`, { quantity: q });
        delete want[li.variant_id];
      }
      for (const [vid, q] of Object.entries(want)) await this.api(`/store/carts/${cart.id}/line-items`, { variant_id: vid, quantity: q });
      return (await this.api(`/store/carts/${cart.id}`)).cart;
    },
    async shippingOptions() { const cart = await this.sync(); const { shipping_options } = await this.api(`/store/shipping-options?cart_id=${cart.id}`); return shipping_options || []; },
    /* full checkout: details, shipping method, payment session, then complete */
    async checkout(form, optionId, onPay) {
      let cart = await this.sync();
      const addr = { first_name: form.first, last_name: form.last || "-", phone: form.phone, address_1: form.address || "Collect and fit at Cartunez, S.P. Road", city: form.city || "Secunderabad", province: "Telangana", postal_code: form.pin || "500003", country_code: "in" };
      await this.api(`/store/carts/${cart.id}`, { email: form.email, shipping_address: addr, billing_address: addr, metadata: { car: form.car || "", note: form.note || "", fulfilment: form.mode } });
      if (optionId) await this.api(`/store/carts/${cart.id}/shipping-methods`, { option_id: optionId });
      cart = (await this.api(`/store/carts/${cart.id}`)).cart;
      const { payment_collection } = await this.api(`/store/payment-collections`, { cart_id: cart.id });
      const provider = C.medusa.provider || "pp_system_default";
      const { payment_collection: pc } = await this.api(`/store/payment-collections/${payment_collection.id}/payment-sessions`, { provider_id: provider });
      const session = (pc.payment_sessions || []).find(s => s.provider_id === provider);
      if (onPay && session) await onPay(session, cart); /* e.g. opens Razorpay with session.data */
      const done = await this.api(`/store/carts/${cart.id}/complete`, {});
      if (done.type !== "order") throw new Error((done.error && done.error.message) || "The payment didn't complete.");
      localStorage.removeItem("cartunez-medusa-cart"); this.cartId = null; Cart.clear();
      return done.order;
    }
  };
  Cart.medusa = M;

  /* Razorpay hand-off for a Medusa Razorpay provider: loads checkout.js on demand and resolves after payment */
  Cart.razorpay = (session, cart) => new Promise((res, rej) => {
    const go = () => {
      const d = session.data || {};
      const rz = new window.Razorpay({
        key: C.medusa.razorpayKey, order_id: d.id, amount: d.amount, currency: d.currency || "INR",
        name: "Cartunez", description: "Car accessories", prefill: { email: cart.email, contact: cart.shipping_address && cart.shipping_address.phone },
        theme: { color: "#0e0f11" }, handler: res, modal: { ondismiss: () => rej(new Error("Payment was cancelled.")) }
      });
      rz.open();
    };
    if (window.Razorpay) return go();
    const s = document.createElement("script"); s.src = "https://checkout.razorpay.com/v1/checkout.js"; s.onload = go; s.onerror = () => rej(new Error("Couldn't load the payment window.")); document.head.appendChild(s);
  });

  if (C.medusa && C.medusa.url && C.medusa.key) M.boot().catch(e => { warn(e); document.documentElement.dataset.shop = "whatsapp"; });
  else document.documentElement.dataset.shop = "whatsapp";

  window.CTZCart = Cart;
})();
