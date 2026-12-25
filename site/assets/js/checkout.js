/* Checkout page. WhatsApp mode builds the order message; Medusa mode runs the Store API checkout. */
(function () {
  const Cart = window.CTZCart, C = window.CTZ_CONFIG || {}, ROOT = document.documentElement.dataset.root || "", IX = document.documentElement.dataset.ix || "";
  const f = document.getElementById("coForm"); if (!f || !Cart) return;
  const $ = s => f.querySelector(s), msg = document.getElementById("coMsg"), btn = $("#coGo");
  const addr = $("#coAddr"), opts = $("#coShip");
  const val = n => (f.elements[n] ? f.elements[n].value.trim() : "");
  const mode = () => (f.querySelector('[name="mode"]:checked') || {}).value || "fit";
  const say = (t, err) => { msg.hidden = !t; msg.textContent = t || ""; msg.classList.toggle("err", !!err); };
  const sync = () => {
    addr.hidden = mode() !== "ship";
    addr.querySelectorAll("input").forEach(i => i.required = mode() === "ship");
    const empty = !Cart.count(); btn.disabled = empty;
    btn.textContent = Cart.mode === "medusa" ? "Pay " + Cart.inr(Cart.subtotal()) : "Send order on WhatsApp";
    document.getElementById("coNote").textContent = Cart.mode === "medusa"
      ? "You pay securely on the next screen. We call you to book the fitting."
      : "Nothing is paid on this website. WhatsApp opens with your order written out, and we reply to confirm stock, fit, the final price and a slot.";
  };
  f.addEventListener("change", sync); Cart.on(sync);

  /* Medusa: show its shipping options as the fulfilment choice */
  let shipping = [];
  const loadShipping = async () => {
    if (Cart.mode !== "medusa" || !Cart.count()) return;
    try {
      shipping = await Cart.medusa.shippingOptions();
      if (shipping.length) opts.innerHTML = shipping.map((o, i) => `<label class="opt"><input type="radio" name="ship" value="${o.id}" ${i ? "" : "checked"}><div><b>${o.name}</b><span>${o.amount ? Cart.inr(o.amount) : "Free"}</span></div></label>`).join("");
    } catch (e) { console.warn(e); }
  };
  new MutationObserver(loadShipping).observe(document.documentElement, { attributes: true, attributeFilter: ["data-shop"] }); loadShipping();

  f.addEventListener("submit", async e => {
    e.preventDefault(); say("");
    if (!f.reportValidity()) return;
    const form = { first: val("first"), last: val("last"), phone: val("phone"), email: val("email"), car: val("car"), note: val("note"), mode: mode(),
      address: [val("a1"), val("a2")].filter(Boolean).join(", "), city: val("city"), pin: val("pin") };
    if (Cart.mode !== "medusa") {
      const extra = { name: (form.first + " " + form.last).trim(), car: form.car, mode: form.mode, note: form.note, address: form.mode === "ship" ? [form.address, form.city, form.pin].filter(Boolean).join(", ") : "" };
      window.open(Cart.whatsappUrl(extra), "_blank", "noopener");
      say("WhatsApp should now be open with your order. Send the message there and we'll reply. Your cart stays here until you clear it.");
      return;
    }
    btn.disabled = true; btn.textContent = "Working…";
    try {
      const pick = f.querySelector('[name="ship"]:checked');
      const provider = (C.medusa && C.medusa.provider) || "";
      const order = await Cart.medusa.checkout(form, pick && pick.value, /razorpay/.test(provider) ? Cart.razorpay : null);
      location.href = ROOT + "order/" + IX + "?id=" + encodeURIComponent(order.display_id || order.id);
    } catch (err) {
      say((err && err.message ? err.message : "Something went wrong.") + " Nothing was charged unless your bank shows it. You can also send the order on WhatsApp.", true);
      sync();
    }
  });
  sync();
})();
