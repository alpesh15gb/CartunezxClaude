#!/usr/bin/env python3
"""Build the Cartunez static site into dist/.

  python3 tools/build.py                 # pretty URLs (/shop/), for nginx
  python3 tools/build.py --explicit      # links end in index.html, for hosts without directory indexes
  python3 tools/build.py --theme cinema  # swap the look (studio is the default)

Content comes from tools/legacy-data.json (the shop's catalogue, builds, services and FAQ).
"""
import json, os, re, shutil, sys, html
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src"
DIST = Path(sys.argv[sys.argv.index("--out") + 1]).resolve() if "--out" in sys.argv else ROOT / "dist"
D = json.loads((ROOT / "tools" / "legacy-data.json").read_text())
EXPLICIT = "--explicit" in sys.argv
THEME = sys.argv[sys.argv.index("--theme") + 1] if "--theme" in sys.argv else "studio"
IX = "index.html" if EXPLICIT else ""
WA = "919949695030"
e = lambda s: html.escape(str(s), quote=True)

def slug(s):
    return re.sub(r"-+", "-", re.sub(r"[^a-z0-9]+", "-", s.lower())).strip("-")[:70]

def inr(n):
    s = f"{int(n):d}"
    if len(s) > 3:
        head, tail = s[:-3], s[-3:]
        head = re.sub(r"(\d)(?=(\d\d)+$)", r"\1,", head)
        s = head + "," + tail
    return "₹" + s

def wa(text):
    from urllib.parse import quote
    return f"https://wa.me/{WA}?text={quote(text)}"

ICON = {
 "bag": '<path d="M6 7h12l-1 13H7z"/><path d="M9 7a3 3 0 0 1 6 0"/>',
 "search": '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
 "menu": '<path d="M4 8h16M4 16h16"/>',
 "x": '<path d="M6 6l12 12M18 6 6 18"/>',
 "arrow": '<path d="M5 12h14M13 6l6 6-6 6"/>',
 "plus": '<path d="M12 5v14M5 12h14"/>',
 "pin": '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
 "phone": '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
 "check": '<path d="m5 12 5 5 9-10"/>',
 "info": '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
 "wa": '<path d="M4 20l1.3-4A8 8 0 1 1 8 18.7z"/><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 .8a4 4 0 0 1-2-2l.8-1-1-2z"/>',
 "filter": '<path d="M4 6h16M7 12h10M10 18h4"/>',
}
def ico(n, cls="ico"):
    return f'<svg class="{cls}" viewBox="0 0 24 24" aria-hidden="true">{ICON[n]}</svg>'

# ---------------- data ----------------
CATS = {c["id"]: c for c in D["CATS"]}
TYPE = {t: (lab, c["id"]) for c in D["CATS"] for t, lab in c["types"]}
PV = D["PV"]
CAT_LABEL = {"audio": "Audio", "lighting": "Lighting", "interior": "Interiors", "exterior": "Exterior", "cameras": "Cameras", "utility": "Utility"}
CAT_BLURB = {
 "audio": "Stereos, speakers, amplifiers and subwoofers, set up to sound right in your cabin.",
 "lighting": "Fog lamps, tail lights, ambient light and brighter headlight bulbs.",
 "interior": "Steering wheels, armrests, chargers and cabin care.",
 "exterior": "Spoilers, grilles, guards and cladding that change how the car looks.",
 "cameras": "Dash cameras, reverse and 360° cameras, and sunshades.",
 "utility": "USB and charging upgrades for every seat.",
}
CAT_IMG = {"audio": "stereos", "lighting": "ambient", "interior": "steering", "exterior": "spoilers", "cameras": "parking", "utility": "chargers"}

used = set()
for i, p in enumerate(D["P"]):
    s = slug(p["name"]) or p["id"]
    while s in used: s += "-" + p["id"][-3:]
    used.add(s)
    n = PV.get(p["type"], 1) or 1
    v = (p.get("v") or 0) % n
    base = p["type"] + ("" if v == 0 else f"-{v+1}")
    p.update(slug=s, url=f"p/{s}/{IX}", img=f"assets/img/parts/{base}-640.jpg", big=f"assets/img/parts/{base}.jpg", i=i,
             tlabel=TYPE.get(p["type"], ("", ""))[0])
P = D["P"]; PBY = {p["id"]: p for p in P}
B = D["B"]

def fit_text(p):
    if not p["fits"]: return "Universal, we check your car first"
    out = []
    for f in p["fits"]:
        out.append("All " + f[1:] + " models" if f.startswith("@") else f)
    return ", ".join(out)

def fit_tag(p):
    if not p["fits"]: return ""
    f = p["fits"][0]
    t = (f[1:] if f.startswith("@") else f)
    return "Fits " + t + (f" +{len(p['fits'])-1}" if len(p["fits"]) > 1 else "")

# shop-by-car list: makes and models the catalogue names, plus common cars brought to the bay
CARS = {}
def addcar(make, model=None):
    CARS.setdefault(make, set())
    if model: CARS[make].add(model)
MAKES = ["Maruti Suzuki", "Hyundai", "Mahindra", "Tata", "Toyota", "Kia", "Honda", "Skoda", "Volkswagen", "MG", "Ford", "Renault", "Nissan", "Mercedes-Benz", "BMW", "Audi"]
for p in P:
    for f in p["fits"]:
        f = f.lstrip("@")
        mk = next((m for m in sorted(MAKES, key=len, reverse=True) if f.startswith(m)), f.split()[0])
        addcar(mk, f[len(mk):].strip() or None)
for mk, ms in {"Maruti Suzuki": ["Ertiga", "Dzire", "WagonR", "XL6"], "Hyundai": ["i20", "Verna", "Exter", "Alcazar"], "Tata": ["Nexon", "Punch", "Harrier", "Safari", "Altroz"],
               "Honda": ["City", "Amaze", "Elevate"], "Kia": ["Carens"], "Toyota": ["Fortuner"], "Renault": ["Kwid", "Kiger", "Triber"], "Nissan": ["Magnite"],
               "Ford": ["Figo", "EcoSport"], "Mercedes-Benz": ["C-Class", "E-Class", "S-Class"], "BMW": ["3 Series", "5 Series", "X1"], "Audi": ["A4", "Q3"]}.items():
    for m in ms: addcar(mk, m)
CARS = {k: sorted(v) for k, v in sorted(CARS.items(), key=lambda kv: MAKES.index(kv[0]) if kv[0] in MAKES else 99)}

# ---------------- layout ----------------
NAV = [("shop/", "Shop", "82 parts across six kinds"), ("builds/", "Builds", "Cars we have fitted"), ("services/", "Services", "What we fit in the bay"), ("visit/", "Visit", "S.P. Road, Secunderabad")]
BOOK = wa("Hi Cartunez, I'd like to book a fitting.")

def page(path, title, body, desc="", current="", scripts=(), hd_over=False, main_cls=""):
    depth = path.count("/")
    r = "../" * depth
    u = lambda x: r + x + (IX if x.endswith("/") or x == "" else "")
    nav = "".join(f'<a href="{u(h)}"{" aria-current=page" if current == h else ""}>{t}</a>' for h, t, _ in NAV[:3])
    mnav = "".join(f'<a href="{u(h)}"><span>{t}<small>{s}</small></span>{ico("arrow")}</a>' for h, t, s in NAV)
    js = ["assets/js/config.js", "assets/js/catalog.js", "assets/js/commerce.js", *scripts, "assets/js/app.js"]
    tags = "".join(f'<script src="{r}{s}" defer></script>' for s in js)
    full = f"{title} | Cartunez" if title else "Cartunez | Car accessories fitted in Secunderabad"
    return f'''<!doctype html>
<html lang="en" class="no-js" data-theme="{THEME}" data-root="{r}" data-ix="{IX}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>{e(full)}</title>
<meta name="description" content="{e(desc or "Cartunez on S.P. Road, Secunderabad: car stereos, lighting, interiors, body kits and cameras, chosen and fitted in our bay.")}">
<meta name="theme-color" content="#f2f3f5">
<meta property="og:title" content="{e(full)}"><meta property="og:type" content="website"><meta property="og:image" content="{r}assets/img/ertiga-build.jpg">
<link rel="icon" href="{r}assets/img/logo-sm.png">
<link rel="preload" href="{r}assets/fonts/inter.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="{r}assets/css/site.css"><link rel="stylesheet" href="{r}assets/css/themes.css">
{tags}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="hd"{" data-over=1" if hd_over else ""}><div class="in">
  <div class="l"><button class="icon-btn menu-btn" data-open="menu" aria-label="Menu">{ico("menu")}</button><nav aria-label="Main">{nav}</nav></div>
  <a class="logo" href="{u("")}" aria-label="Cartunez home"><img src="{r}assets/img/logo-sm.png" alt="Cartunez" width="97" height="88"></a>
  <div class="r"><a class="book" href="{BOOK}" target="_blank" rel="noopener">Book a fitting</a>
    <a class="icon-btn" href="{u("shop/")}#search" aria-label="Search the shop">{ico("search")}</a>
    <button class="icon-btn" data-open="cart" aria-label="Cart">{ico("bag")}<span class="badge" data-cart>0</span></button></div>
</div></header>

<div class="sheet left" id="menu" aria-hidden="true"><div class="scrim"></div><div class="panel" role="dialog" aria-label="Menu">
  <div class="top"><b>Menu</b><button class="icon-btn" data-close aria-label="Close">{ico("x")}</button></div>
  <nav class="mnav">{mnav}</nav>
  <div class="mfoot"><a class="btn k full" href="{BOOK}" target="_blank" rel="noopener">Book a fitting</a><span>Shop No. 12 &amp; 13, S.P. Road, Secunderabad</span><span>Mon to Sat 11 AM to 10 PM, Sun 11:30 AM to 6 PM</span></div>
</div></div>

<div class="sheet right" id="cart" aria-hidden="true"><div class="scrim"></div><div class="panel" role="dialog" aria-label="Your cart">
  <div class="top"><b>Your cart <small class="muted" data-cart-count></small></b><button class="icon-btn" data-close aria-label="Close">{ico("x")}</button></div>
  <div class="cart-items" data-cart-list></div>
  <div class="cart-foot" data-cart-foot hidden>
    <div class="row"><span class="muted">Total shown</span><b class="price" data-cart-total></b></div>
    <a class="btn k full" href="{u("checkout/")}">Checkout</a>
    <a class="btn g full" data-wa-cart href="#" target="_blank" rel="noopener">{ico("wa")} Send cart on WhatsApp</a>
    <small class="muted">We confirm stock, fit and the final price before any fitting.</small>
  </div>
</div></div>

<main id="main" class="{main_cls}">
{body}
</main>

<footer class="ft"><div class="wrap">
  <div class="top">
    <div><img class="lg" src="{r}assets/img/logo.png" alt="Cartunez" width="132" height="120" loading="lazy"><p class="muted" style="margin-top:16px;max-width:320px;color:var(--ft-muted)">Car accessories, chosen and fitted in our Secunderabad bay since 2014.</p></div>
    <div><h4>Shop</h4><ul>{"".join(f'<li><a href="{u("shop/"+c+"/")}">{CAT_LABEL[c]}</a></li>' for c in CATS)}</ul></div>
    <div><h4>Cartunez</h4><ul><li><a href="{u("builds/")}">Builds</a></li><li><a href="{u("services/")}">Services</a></li><li><a href="{u("services/")}#faq">Questions</a></li><li><a href="{u("visit/")}">Visit the shop</a></li></ul></div>
    <div><h4>Talk to us</h4><ul><li><a href="tel:+919949695030">+91 99496 95030</a></li><li><a href="https://wa.me/{WA}" target="_blank" rel="noopener">WhatsApp</a></li><li><a href="mailto:adnan@cartunez.in">adnan@cartunez.in</a></li><li><a href="https://www.instagram.com/cartunez_hyd/" target="_blank" rel="noopener">Instagram @cartunez_hyd</a></li></ul></div>
  </div>
  <div class="bot">
    <p>Shop No. 12 &amp; 13, beside Veer Hanuman Temple, S.P. Road, Secunderabad 500003. Prices are the shop's listed prices; we confirm fit and the final price before any work starts.</p>
    <p>Product photos show the kind of part, not always the exact one. Some build images are the shop's Instagram promotions. The 3D car on the home page is "Car Concept" by Eric Chadwick, Darmstadt Graphics Group (Khronos glTF sample, CC BY 4.0); it is not a Cartunez build.</p>
    <p>© 2026 Cartunez</p>
  </div>
</div></footer>
<a class="wa" href="https://wa.me/{WA}" target="_blank" rel="noopener" aria-label="WhatsApp Cartunez">{ico("wa")}</a>
</body></html>'''

def card(p, r):
    hay = e(" ".join([p["name"], p["brand"], p["tlabel"], CAT_LABEL.get(p["cat"], ""), p["sku"], *p["fits"]]).lower())
    tag = fit_tag(p)
    return f'''<article class="pc rv" data-i="{p["i"]}" data-hay="{hay}" data-fit="{e("|".join(p["fits"]))}" data-brand="{e(p["brand"])}" data-price="{p["price"]}" data-name="{e(p["name"])}">
<a class="im" href="{r}{p["url"]}" tabindex="-1"><img src="{r}{p["img"]}" alt="" loading="lazy" width="640" height="640">{f'<span class="tag">{e(tag)}</span>' if tag else ""}</a>
<div class="bd"><span class="br">{e(p["brand"] or p["tlabel"])}</span><a class="nm" href="{r}{p["url"]}">{e(p["name"])}</a>
<div class="pf"><span class="price">{inr(p["price"])}</span><button class="add" data-add="{p["id"]}" aria-label="Add to cart">{ico("plus")}</button></div></div></article>'''

def bcard(b, r):
    return f'''<a class="bc rv" href="{r}builds/{b["id"]}/{IX}"><img src="{r}assets/img/{b["img"]}" alt="{e(b["alt"])}" loading="lazy">{'<span class="flag">Shop promotion image</span>' if b.get("promo") else ""}
<div class="bd"><span class="k">{e(b["car"])} · {e(b["when"])}</span><h3>{e(b["title"])}</h3><p>{e(b["intro"])}</p></div></a>'''

# ---------------- pages ----------------
def home():
    r = ""
    heads = {
      "default": ("Get your car rolling in style.", 'Car accessories, chosen and fitted in our <b>Secunderabad</b> bay.', None),
      "lighting": ("Light it your way.", "Fog lamps, tail lights, ambient light and brighter bulbs.", "lighting"),
      "audio": ("Hear every note.", "Stereos, speakers, amps and subs, tuned for your cabin.", "audio"),
      "interior": ("Sit somewhere better.", "Seat covers, steering wheels, armrests and chargers.", "interior"),
      "exterior": ("Change the stance.", "Spoilers, grilles, guards and cladding.", "exterior"),
      "cameras": ("See all around.", "Dash cameras, reverse and 360° cameras.", "cameras"),
    }
    seg = "".join(f'<button type="button" data-view="{v}" aria-pressed="false">{t}</button>' for v, t in [("lighting", "Lighting"), ("audio", "Audio"), ("interior", "Interiors"), ("exterior", "Exterior"), ("cameras", "Cameras")])
    hs = ""
    for k, (h, sub, cat) in heads.items():
        link = f'<a class="arrow" href="shop/{cat}/{IX}" style="margin-top:14px">Shop {CAT_LABEL[cat].lower()} {ico("arrow")}</a>' if cat else ""
        hs += f'<div data-head="{k}"{"" if k == "default" else " hidden"}><{"h1" if k == "default" else "h2"} class="h1">{h}</{"h1" if k == "default" else "h2"}><p>{sub}</p>{link}</div>'
    hero = f'''<section class="hero" data-hero="studio" aria-label="Cartunez">
<div class="stage"><div class="word" aria-hidden="true">CARTUNEZ</div><div class="gl"></div>
<img class="fallback" src="assets/seq/turntable/poster.webp" alt="A red concept car in a white studio" width="1280" height="720" fetchpriority="high">
<div class="top"><div class="seg" role="group" aria-label="Show a kind of part">{seg}</div><div class="heads">{hs}</div></div>
<div class="bot"><div class="cta"><a class="btn k" href="shop/{IX}">Shop parts</a><a class="btn g" href="builds/{IX}">See our builds</a></div>
<div class="stats"><div><b>11+</b>years</div><div><b>25+</b>brands</div><div><b>10,000+</b>customers</div><small>as shared on @cartunez_hyd</small></div></div>
<div class="dots" aria-hidden="true"><i class="on"></i><i></i><i></i></div></div></section>'''

    counts = {c: sum(1 for p in P if p["cat"] == c) for c in CATS}
    cats = "".join(f'''<a class="cat rv" href="shop/{c}/{IX}"><div><div class="n">{CAT_LABEL[c]}</div><div class="c">{counts[c]} parts</div></div><img src="assets/img/parts/{CAT_IMG[c]}-640.jpg" alt="" loading="lazy" width="640" height="640"><span class="go">{ico("arrow")}</span></a>''' for c in CATS)
    makes = "".join(f'<a class="chip" href="shop/{IX}?car={e(m)}">{e(m)}</a>' for m in list(CARS)[:10])
    mk_opts = '<option value="">Choose a make</option>' + "".join(f"<option>{e(m)}</option>" for m in CARS)

    picks, seen = [], set()
    for p in sorted(P, key=lambda p: (not p["brand"], -p["price"])):
        if p["cat"] in seen and len(picks) < 6: continue
        seen.add(p["cat"]); picks.append(p)
        if len(picks) == 8: break
    feat = "".join(card(p, r) for p in picks)

    svc_img = {"ertiga": "ertiga-seats.jpg", "sclass": "sclass-after-wide.jpg", "figo": "figo-damping.jpg", "thar": "thar-night.jpg"}
    tabs, panes = "", ""
    for i, s in enumerate(D["SERVICES"]):
        img = {"Infotainment and audio": "ertiga-joying.jpg", "Hydro dipping": "ertiga-steering.jpg", "Custom-fit floor mats": "parts/armrests.jpg", "Performance and utility": "parts/chargers.jpg", "Sound damping": "figo-damping.jpg"}.get(s["t"]) or svc_img.get(s.get("b"), "ertiga-build.jpg")
        link = f'<a class="arrow" href="builds/{s["b"]}/{IX}">See it on a build {ico("arrow")}</a>' if s.get("b") else f'<a class="arrow" href="{wa("Hi Cartunez, I would like to ask about " + s["t"].lower() + ".")}" target="_blank" rel="noopener">Ask us about it {ico("arrow")}</a>'
        tabs += f'<button class="chip" type="button" data-tab="s{i}" aria-pressed="{str(i == 0).lower()}">{e(D["ASK"][i] if i < len(D["ASK"]) else s["t"])}</button>'
        panes += f'<div class="pane{" on" if i == 0 else ""}" data-pane="s{i}"><img src="assets/img/{img}" alt="" loading="lazy"><div><h3>{e(s["t"])}</h3><p>{e(s["d"])}</p>{link}</div></div>'

    body = f'''{hero}
<section class="sec"><div class="wrap">
  <div class="sec-head rv"><div><p class="eyebrow">Shop</p><h2 class="h2">Find the part.<br>We'll fit it.</h2></div><a class="arrow" href="shop/{IX}">All {len(P)} parts {ico("arrow")}</a></div>
  <div class="cats">{cats}</div>
</div></section>

<section class="sec tight alt"><div class="wrap">
  <div class="sec-head rv"><div><p class="eyebrow">Shop for your car</p><h2 class="h2">What do you drive?</h2><p class="lede">Pick your car and we show the parts made for it, plus the ones we can fit to any car.</p></div></div>
  <form class="car-pick rv" action="shop/{IX}"><label class="field">Make<select class="select" id="pickMake" name="make">{mk_opts}</select></label>
  <label class="field">Model<select class="select" id="pickModel" name="model"></select></label><button class="btn k" id="pickGo" style="align-self:end;height:52px">Show parts</button></form>
  <div class="brands rv">{makes}</div>
</div></section>

<section class="seq" data-seq="assets/seq/turntable/" data-fit="contain" data-scale="0.8" data-scale-s="1.55" data-dy="-0.01" aria-label="A car turning through every angle">
  <div class="stick"><div class="word" aria-hidden="true">EVERY ANGLE</div><canvas aria-hidden="true"></canvas><img class="poster" src="assets/seq/turntable/poster.webp" alt="A red concept car seen from the side" loading="lazy">
  <div class="cap"><p class="eyebrow">How we work</p><h2 class="h2">Every part, from every side.</h2></div>
  <div class="notes"><div class="note on" data-note="0,.34"><b>Checked against your car.</b>Model, year and wiring, before anything is ordered.</div>
  <div class="note" data-note=".34,.67"><b>Fitted in our bay.</b>Our own team, on S.P. Road, while you wait or by appointment.</div>
  <div class="note" data-note=".67,1.01"><b>Shown to you working.</b>We test every light, speaker and camera with you before you drive off.</div></div>
  <div class="bar"><i></i></div></div>
</section>

<section class="sec"><div class="wrap">
  <div class="sec-head rv"><div><p class="eyebrow">Popular now</p><h2 class="h2">Parts people fit most.</h2></div><a class="arrow" href="shop/{IX}">Shop everything {ico("arrow")}</a></div>
  <div class="grid">{feat}</div>
</div></section>

<section class="sec alt"><div class="wrap">
  <div class="sec-head rv"><div><p class="eyebrow">Builds</p><h2 class="h2">Cars that left our bay.</h2><p class="lede">Each build lists the parts we used, so you can shop the same look.</p></div><a class="arrow" href="builds/{IX}">All builds {ico("arrow")}</a></div>
  <div class="builds">{"".join(bcard(b, r) for b in B)}</div>
</div></section>

<section class="sec" data-tabset><div class="wrap">
  <div class="sec-head rv"><div><p class="eyebrow">Services</p><h2 class="h2">More than parts.</h2></div><a class="arrow" href="services/{IX}">All services {ico("arrow")}</a></div>
  <div class="tabs rv" data-tabs>{tabs}</div><div class="panes rv">{panes}</div>
</div></section>

<section class="sec alt"><div class="wrap">
  <div class="sec-head rv"><div><p class="eyebrow">A fitting at Cartunez</p><h2 class="h2">Three steps. No surprises.</h2></div></div>
  <div class="steps"><div class="step rv"><h3>Tell us your car</h3><p>Send your cart or a photo on WhatsApp, or walk in. We check what fits.</p></div>
  <div class="step rv"><h3>Get the price first</h3><p>You get the full price for the part and the fitting before any work starts.</p></div>
  <div class="step rv"><h3>Drive off sorted</h3><p>We fit it in our bay and test it with you, then you're on your way.</p></div></div>
</div></section>
{visit_block()}'''
    return page("", "", body, current="", hd_over=True, scripts=("assets/js/seq.js",))

def visit_block(r=""):
    days = [(1, "Monday"), (2, "Tuesday"), (3, "Wednesday"), (4, "Thursday"), (5, "Friday"), (6, "Saturday"), (0, "Sunday")]
    hours = "".join(f'<dt data-day="{d}">{n}</dt><dd data-day="{d}">{"11:30 AM to 6 PM" if d == 0 else "11 AM to 10 PM"}</dd>' for d, n in days)
    maps = "https://www.google.com/maps/search/?api=1&query=Cartunez%2C%20S.P.%20Road%2C%20Secunderabad"
    return f'''<section class="sec"><div class="wrap"><div class="visit">
  <div class="vcard rv"><p class="eyebrow">Visit</p><h2 class="h2" style="margin-top:8px">The bay on S.P. Road.</h2>
  <p class="lede" style="margin-top:14px">Shop No. 12 &amp; 13, beside Veer Hanuman Temple, S.P. Road, Secunderabad 500003.</p>
  <div class="open" data-open-now><i></i><span>Hours below</span></div>
  <div class="acts"><a class="btn k" href="{maps}" target="_blank" rel="noopener">{ico("pin")} Directions</a><a class="btn g" href="tel:+919949695030">{ico("phone")} Call</a><a class="btn g" href="{BOOK}" target="_blank" rel="noopener">{ico("wa")} WhatsApp</a></div></div>
  <div class="vcard rv"><p class="eyebrow">Opening hours</p><dl class="hours">{hours}</dl><p class="muted" style="margin-top:18px;font-size:14px">Fittings take from 30 minutes to a full day. Message us to book a slot.</p></div>
</div></div></section>'''

def shop(cat=None):
    depth = 1 if not cat else 2
    r = "../" * depth
    items = [p for p in P if not cat or p["cat"] == cat]
    title = CAT_LABEL[cat] if cat else "Shop"
    lede = CAT_BLURB[cat] if cat else "Every part we stock, with the price we charge. Pick your car to see what fits."
    clist = f'<a href="{r}shop/{IX}" class="{"" if cat else "on"}">All parts<small>{len(P)}</small></a>' + "".join(
        f'<a href="{r}shop/{c}/{IX}" class="{"on" if c == cat else ""}">{CAT_LABEL[c]}<small>{sum(1 for p in P if p["cat"] == c)}</small></a>' for c in CATS)
    brands = sorted({p["brand"] for p in items if p["brand"]})
    car_opts = '<option value="">Any car</option>' + "".join(f'<optgroup label="{e(mk)}"><option value="{e(mk)}">All {e(mk)}</option>' + "".join(f'<option value="{e(mk + " " + m)}">{e(m)}</option>' for m in ms) + "</optgroup>" for mk, ms in CARS.items())
    br_opts = '<option value="">Any brand</option>' + "".join(f"<option>{e(b)}</option>" for b in brands)
    mx = '<option value="">Any price</option>' + "".join(f'<option value="{v}">Up to {inr(v)}</option>' for v in (1000, 3000, 5000, 10000, 25000, 50000))
    types = ""
    if cat:
        types = '<div><h4>Kinds</h4><div class="flist">' + "".join(f'<button type="button" onclick="var q=document.getElementById(\'fQ\');q.value=this.dataset.q;q.dispatchEvent(new Event(\'input\'))" data-q="{e(lab.lower().split(" and ")[0])}">{e(lab)}<small>{sum(1 for p in items if p["type"] == t)}</small></button>' for t, lab in CATS[cat]["types"]) + "</div></div>"
    crumbs = f'<a href="{r}{IX}">Home</a><span>/</span><a href="{r}shop/{IX}">Shop</a>' + (f"<span>/</span><span>{title}</span>" if cat else "")
    body = f'''<section class="ph"><div class="wrap"><nav class="crumbs" aria-label="Breadcrumb">{crumbs}</nav><h1 class="h1">{title}</h1><p class="lede" style="margin-top:14px">{lede}</p></div></section>
<section class="sec tight" style="padding-top:0"><div class="wrap shop" data-shopgrid>
  <aside class="filters" aria-label="Filters">
    <div><h4>Category</h4><div class="flist">{clist}</div></div>{types}
    <label class="field">Your car<select class="select" id="fCar">{car_opts}</select></label>
    <label class="field">Brand<select class="select" id="fBrand">{br_opts}</select></label>
    <label class="field">Price<select class="select" id="fMax">{mx}</select></label>
    <div style="display:flex;gap:8px"><button class="btn g sm" type="button" id="fClear">Clear</button><button class="btn k sm filter-btn" type="button" id="fDone">Show parts</button></div>
  </aside>
  <div>
    <div class="toolbar"><label class="search" id="search">{ico("search")}<span class="sr">Search parts</span><input class="input" id="fQ" type="search" placeholder="Search parts, brands or cars"></label>
    <button class="btn g sm filter-btn" type="button" id="fToggle">{ico("filter")} Filters</button>
    <span class="count" id="fCount">{len(items)} parts</span>
    <select class="select" id="fSort" aria-label="Sort"><option value="featured">Featured</option><option value="low">Price, low to high</option><option value="high">Price, high to low</option><option value="name">Name</option></select></div>
    <div class="grid">{"".join(card(p, r) for p in items)}</div>
    <div class="none" hidden><p>No parts match that yet.</p><p style="margin-top:8px"><a class="arrow" href="{wa("Hi Cartunez, I am looking for a part that I couldn't find on the site:")}" target="_blank" rel="noopener">Ask us on WhatsApp {ico("arrow")}</a></p></div>
  </div>
</div></section>'''
    return page(f"shop/{cat}/" if cat else "shop/", title, body, desc=lede, current="shop/")

def product(p):
    r = "../../"
    cat = p["cat"]
    builds = [b for b in B if p["id"] in b["shop"]]
    rel = [q for q in P if q["cat"] == cat and q["id"] != p["id"]][:4]
    used_on = "".join(f'<a class="chip" href="{r}builds/{b["id"]}/{IX}">Used on: {e(b["title"])}</a>' for b in builds)
    ask = wa(f"Hi Cartunez, will the {p['name']} ({p['sku']}) fit my car? It's a ")
    body = f'''<div class="wrap"><div class="pdp">
  <div class="gal"><img src="{r}{p["big"]}" alt="" width="1200" height="1200"><span class="cap">Example photo of a {e(p["tlabel"].lower().rstrip("s"))}</span></div>
  <div>
    <nav class="crumbs" aria-label="Breadcrumb"><a href="{r}shop/{IX}">Shop</a><span>/</span><a href="{r}shop/{cat}/{IX}">{CAT_LABEL[cat]}</a><span>/</span><span>{e(p["tlabel"])}</span></nav>
    <p class="eyebrow">{e(p["brand"] or p["tlabel"])}</p><h1>{e(p["name"])}</h1>
    <div class="pr price">{inr(p["price"])}<small>The shop's listed price. Fitting is quoted with your car.</small></div>
    <div class="buybox"><div class="line1"><div class="qty"><button type="button" data-pq="-1" aria-label="One less">−</button><span id="pdpQty">1</span><button type="button" data-pq="1" aria-label="One more">+</button></div>
    <button class="btn k" data-add="{p["id"]}" data-qty-from="#pdpQty">Add to cart</button></div>
    <a class="btn g" href="{ask}" target="_blank" rel="noopener">{ico("wa")} Ask if it fits my car</a></div>
    <div class="fitnote">{ico("info")}<span>We check your car's model, year and wiring before we order or fit anything, and tell you the full price first.</span></div>
    <dl class="facts"><div><dt>Fits</dt><dd>{e(fit_text(p))}</dd></div><div><dt>Kind</dt><dd>{e(p["tlabel"])}</dd></div>{f'<div><dt>Brand</dt><dd>{e(p["brand"])}</dd></div>' if p["brand"] else ""}<div><dt>Code</dt><dd>{e(p["sku"])}</dd></div><div><dt>Fitting</dt><dd>In our bay on S.P. Road, Secunderabad</dd></div></dl>
    {f'<div class="brands">{used_on}</div>' if used_on else ""}
  </div>
</div></div>
{f'<section class="sec"><div class="wrap"><div class="sec-head"><h2 class="h2">More {CAT_LABEL[cat].lower()}</h2><a class="arrow" href="{r}shop/{cat}/{IX}">See all {ico("arrow")}</a></div><div class="grid">' + "".join(card(q, r) for q in rel) + "</div></div></section>" if rel else ""}'''
    return page(f"p/{p['slug']}/", p["name"], body, desc=f"{p['name']}, {inr(p['price'])}, fitted at Cartunez in Secunderabad.", current="shop/")

def builds_index():
    r = "../"
    body = f'''<section class="ph"><div class="wrap"><nav class="crumbs"><a href="{r}{IX}">Home</a><span>/</span><span>Builds</span></nav><h1 class="h1">Builds</h1><p class="lede" style="margin-top:14px">Cars that left our bay, with every part we fitted. Tap a build to see the parts and shop the same look.</p></div></section>
<section class="sec tight" style="padding-top:0"><div class="wrap"><div class="builds">{"".join(bcard(b, r) for b in B)}</div>
<p class="note-promo">Some build images are the shop's Instagram promotions, marked on each build. Real photos of every build are being added.</p></div></section>'''
    return page("builds/", "Builds", body, current="builds/")

def build_page(b):
    r = "../../"
    hots = "".join(f'<button type="button" class="hot" style="left:{pt["x"]}%;top:{pt["y"]}%" aria-label="{e(pt["n"])}"><span>{e(pt["n"])}</span></button>' for pt in b["parts"] if "x" in pt)
    plist = "".join(f'<li><span>{e(pt["n"])}</span><small>{e(TYPE.get(pt["t"], (pt["t"], ""))[0])}</small></li>' for pt in b["parts"])
    shopn = [PBY[i] for i in b["shop"] if i in PBY]
    ba = ""
    if b.get("before"):
        ba = f'''<section class="sec tight"><div class="wrap"><div class="sec-head"><h2 class="h2">Before and after</h2></div><div class="ba">
<figure><img src="{r}assets/img/{b["before"]}" alt="The car before the work" loading="lazy"><figcaption>Before</figcaption></figure>
<figure><img src="{r}assets/img/{b["img"]}" alt="{e(b["alt"])}" loading="lazy"><figcaption>After</figcaption></figure></div></div></section>'''
    others = [x for x in B if x["id"] != b["id"]][:2]
    w = "min(1100px,100% - 2*var(--gut))" if not b.get("portrait") else "min(620px,100% - 2*var(--gut))"
    body = f'''<section class="bhero"><div class="wrap" style="padding-top:clamp(28px,4vw,56px)">
  <nav class="crumbs"><a href="{r}builds/{IX}">Builds</a><span>/</span><span>{e(b["car"])}</span></nav>
  <p class="eyebrow">{e(b["car"])} · {e(b["when"])}</p><h1 class="h1" style="margin-top:8px">{e(b["title"])}</h1><p class="lede" style="margin-top:14px">{e(b["intro"])}</p>
  <div class="frame" style="width:{w};margin:32px auto 0"><img src="{r}assets/img/{b["img"]}" alt="{e(b["alt"])}" width="{b["w"]}" height="{b["h"]}">{hots}</div>
  {f'<p class="note-promo" style="text-align:center">{e(D["PROMO_NOTE"])}</p>' if b.get("promo") else ""}
</div></section>
<section class="sec tight"><div class="wrap" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:40px">
  <div><h2 class="h3">What we fitted</h2><ul class="plist" style="margin-top:16px">{plist}</ul></div>
  <div><h2 class="h3">Want the same on your car?</h2><p class="muted" style="margin-top:10px">Send us your car and we'll price the parts and the fitting.</p><a class="btn k" style="margin-top:18px" href="{wa("Hi Cartunez, I saw the " + b["title"] + " build. Could you price the same for my car? It's a ")}" target="_blank" rel="noopener">{ico("wa")} Ask for a price</a></div>
</div></section>
{ba}
{f'<section class="sec tight alt"><div class="wrap"><div class="sec-head"><h2 class="h2">Shop this build</h2></div><div class="grid">' + "".join(card(p, r) for p in shopn) + "</div></div></section>" if shopn else ""}
<section class="sec"><div class="wrap"><div class="sec-head"><h2 class="h2">More builds</h2></div><div class="builds">{"".join(bcard(x, r) for x in others)}</div></div></section>'''
    return page(f"builds/{b['id']}/", b["title"], body, desc=b["intro"], current="builds/")

def services():
    r = "../"
    rows = ""
    for i, s in enumerate(D["SERVICES"]):
        icon = D["SVC_ICON"].get(s["i"], "")
        link = f'<a class="arrow" href="{r}builds/{s["b"]}/{IX}">See it on a build {ico("arrow")}</a>' if s.get("b") else ""
        rows += f'<div class="step rv svc"><span class="svc-i">{icon}</span><h3>{e(s["t"])}</h3><p>{e(s["d"])}</p>{link}</div>'
    faq = "".join(f'<details class="faq rv"><summary>{e(q)}</summary><p>{e(a)}</p></details>' for q, a in D["FAQ"])
    body = f'''<section class="ph"><div class="wrap"><nav class="crumbs"><a href="{r}{IX}">Home</a><span>/</span><span>Services</span></nav><h1 class="h1">Services</h1><p class="lede" style="margin-top:14px">What we do in the bay, beyond selling parts. Every job gets a price before it starts.</p></div></section>
<section class="sec tight" style="padding-top:0"><div class="wrap"><div class="steps svcs">{rows}</div></div></section>
<section class="sec alt" id="faq"><div class="narrow"><div class="sec-head"><h2 class="h2">Questions</h2></div>{faq}</div></section>
{visit_block(r)}'''
    return page("services/", "Services", body, current="services/")

def visit():
    r = "../"
    body = f'''<section class="ph"><div class="wrap"><nav class="crumbs"><a href="{r}{IX}">Home</a><span>/</span><span>Visit</span></nav><h1 class="h1">Visit the shop</h1></div></section>{visit_block(r)}'''
    return page("visit/", "Visit", body, current="visit/")

def cart_page():
    r = "../"
    body = f'''<section class="ph"><div class="narrow"><h1 class="h1">Your cart</h1></div></section>
<section class="sec tight" style="padding-top:0"><div class="narrow"><div class="cart-items" style="padding:0" data-cart-list></div>
<div class="cart-foot" style="padding:24px 0" data-cart-foot hidden><div class="row"><span class="muted">Total shown</span><b class="price" data-cart-total></b></div>
<a class="btn k full" href="{r}checkout/{IX}">Checkout</a><a class="btn g full" data-wa-cart href="#" target="_blank" rel="noopener">{ico("wa")} Send cart on WhatsApp</a></div></div></section>'''
    return page("cart/", "Cart", body)

def checkout():
    r = "../"
    body = f'''<section class="ph"><div class="wrap"><h1 class="h1">Checkout</h1><p class="lede" id="coNote" style="margin-top:14px"></p></div></section>
<section class="sec tight" style="padding-top:0"><div class="wrap co">
<form id="coForm" novalidate>
  <fieldset><legend>Your details</legend>
    <div class="two"><label class="field">First name<input class="input" name="first" required autocomplete="given-name"></label><label class="field">Last name<input class="input" name="last" autocomplete="family-name"></label></div>
    <div class="two"><label class="field">Phone<input class="input" name="phone" type="tel" required autocomplete="tel" inputmode="tel"></label><label class="field">Email<input class="input" name="email" type="email" autocomplete="email"></label></div>
    <label class="field">Your car<input class="input" name="car" placeholder="For example, Maruti Suzuki Ertiga 2023"></label>
  </fieldset>
  <fieldset><legend>Fitting or delivery</legend><div id="coShip" style="display:grid;gap:10px">
    <label class="opt"><input type="radio" name="mode" value="fit" checked><div><b>Fit it at the Cartunez bay</b><span>We book a slot with you on S.P. Road, Secunderabad.</span></div></label>
    <label class="opt"><input type="radio" name="mode" value="ship"><div><b>Deliver it to me</b><span>Delivery cost is confirmed with your order.</span></div></label></div>
    <div id="coAddr" hidden style="display:grid;gap:14px"><label class="field">Address<input class="input" name="a1" autocomplete="address-line1"></label><label class="field">Area or landmark<input class="input" name="a2" autocomplete="address-line2"></label>
    <div class="two"><label class="field">City<input class="input" name="city" autocomplete="address-level2" value="Hyderabad"></label><label class="field">PIN code<input class="input" name="pin" inputmode="numeric" autocomplete="postal-code"></label></div></div>
  </fieldset>
  <fieldset><legend>Anything else?</legend><label class="field">Note<textarea class="input" name="note" placeholder="Colour, timing, or a question"></textarea></label></fieldset>
  <div class="msg" id="coMsg" hidden role="status"></div>
  <button class="btn k full" id="coGo" type="submit">Send order on WhatsApp</button>
</form>
<aside class="summary"><b>Order summary</b><div data-cart-list="summary"></div><div class="row"><span class="muted">Total shown</span><b class="price" data-cart-total></b></div><small class="muted">We confirm stock, fit and the final price before any work starts.</small></aside>
</div></section>'''
    return page("checkout/", "Checkout", body, scripts=("assets/js/checkout.js",))

def order():
    r = "../"
    body = f'''<section class="ph"><div class="narrow" style="text-align:center"><h1 class="h1">Thank you.</h1><p class="lede" style="margin:14px auto 0">Your order is in. We'll call you to confirm the fitting slot.</p>
<p style="margin-top:28px"><a class="btn k" href="{r}{IX}">Back to Cartunez</a></p></div></section>
<script>(function(){{var id=new URLSearchParams(location.search).get("id");if(id)document.querySelector(".lede").textContent="Order "+id.replace(/[^\\w-]/g,"")+" is in. We'll call you to confirm the fitting slot.";}})()</script>'''
    return page("order/", "Order placed", body)

def notfound():
    body = f'''<section class="ph"><div class="narrow" style="text-align:center"><p class="eyebrow">404</p><h1 class="h1">That page isn't here.</h1><p class="lede" style="margin:14px auto 0">It may have moved. The shop and the builds are a tap away.</p>
<p style="margin-top:28px;display:flex;gap:10px;justify-content:center"><a class="btn k" href="/shop/">Shop</a><a class="btn g" href="/">Home</a></p></div></section>'''
    return page("", "Not found", body).replace('data-root=""', 'data-root="/"').replace('href="assets/', 'href="/assets/').replace('src="assets/', 'src="/assets/')

# ---------------- write ----------------
def write(path, text):
    f = DIST / path; f.parent.mkdir(parents=True, exist_ok=True); f.write_text(text)

if DIST.exists(): shutil.rmtree(DIST)
shutil.copytree(SRC, DIST)
# small logo for the header and favicon
try:
    from PIL import Image
    im = Image.open(SRC / "assets/img/logo.png").convert("RGBA")
    h = 88; im.resize((round(im.width * h / im.height), h), Image.LANCZOS).save(DIST / "assets/img/logo-sm.png", optimize=True)
    im.resize((264, 240), Image.LANCZOS).save(DIST / "assets/img/logo.png", optimize=True)
except Exception as ex:
    print("logo resize skipped:", ex); shutil.copy(SRC / "assets/img/logo.png", DIST / "assets/img/logo-sm.png")

cat_js = {"products": [{k: p[k] for k in ("id", "sku", "name", "brand", "type", "cat", "price", "fits", "url", "img")} for p in P]}
write("assets/js/catalog.js", "window.CTZ_CATALOG=" + json.dumps(cat_js, ensure_ascii=False, separators=(",", ":")) + ";window.CTZ_CARS=" + json.dumps(CARS, ensure_ascii=False, separators=(",", ":")) + ";")
write("index.html", home())
write("shop/index.html", shop())
for c in CATS: write(f"shop/{c}/index.html", shop(c))
for p in P: write(f"p/{p['slug']}/index.html", product(p))
write("builds/index.html", builds_index())
for b in B: write(f"builds/{b['id']}/index.html", build_page(b))
write("services/index.html", services())
write("visit/index.html", visit())
write("cart/index.html", cart_page())
write("checkout/index.html", checkout())
write("order/index.html", order())
write("404.html", notfound())
urls = ["", "shop/", *[f"shop/{c}/" for c in CATS], *[f"p/{p['slug']}/" for p in P], "builds/", *[f"builds/{b['id']}/" for b in B], "services/", "visit/"]
write("sitemap.xml", '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + "".join(f"<url><loc>https://cartunez.in/{u}</loc></url>" for u in urls) + "</urlset>")
write("robots.txt", "User-agent: *\nAllow: /\nSitemap: https://cartunez.in/sitemap.xml\n")
n = sum(1 for _ in DIST.rglob("*.html"))
print(f"built {n} pages into {DIST} (theme {THEME}{', explicit index links' if EXPLICIT else ''})")
