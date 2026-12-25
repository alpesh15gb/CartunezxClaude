/* Cartunez image-sequence engine.
   Scroll progress through a tall section picks a frame from a pre-rendered sequence and draws it on a canvas,
   so motion that looks 3D costs only images: no WebGL on the visitor's phone.

   Markup:
     <section class="seq" data-seq="assets/seq/turntable/" data-fit="contain" data-holds="0:.08,.92:1">
       <div class="stick"><canvas></canvas><img class="poster" src="assets/seq/turntable/poster.webp" alt="..."></div>
     </section>
   The folder holds manifest.json: {count, pattern:"{size}/{i}.webp", pad, sizes:{l:[w,h], s:[w,h]}, poster}.
   tools/make-sequence.py turns a video into such a folder with ffmpeg.

   What it does
   - loads the small set on narrow or low-memory devices, the large set elsewhere
   - fetches the nearest frames first, a few at a time, then fills in the rest when idle
   - keeps at most `budget` decoded frames and releases the ones furthest from the playhead
   - draws the nearest loaded frame while the exact one is still on its way, so fast scrolls never show a blank
   - redraws only when the frame or the canvas size changes, at the device's pixel ratio
   - `holds` map a scroll range to a single frame, so the copy can sit still on a pose
   - with reduced motion it shows the poster and loads nothing more */
(function () {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  class Sequence {
    constructor(el) {
      this.el = el;
      this.base = el.dataset.seq.replace(/\/?$/, "/");
      this.canvas = el.querySelector("canvas");
      this.poster = el.querySelector(".poster");
      this.ctx = this.canvas.getContext("2d", { alpha: true });
      this.fit = el.dataset.fit || "contain";
      this.holds = (el.dataset.holds || "").split(",").filter(Boolean).map(s => { const [a, b] = s.split(":").map(Number); return [a, b]; });
      this.frames = []; this.state = []; this.queue = new Set();
      this.cur = -1; this.want = 0; this.drawn = -1; this.p = 0;
      this.inflight = 0; this.max = 6;
      this.listeners = [];
    }
    async init() {
      const m = await fetch(this.base + "manifest.json").then(r => r.json());
      this.m = m; this.n = m.count;
      const small = innerWidth < 760 || (navigator.deviceMemory && navigator.deviceMemory <= 4) || (navigator.connection && navigator.connection.saveData);
      this.size = small && m.sizes.s ? "s" : "l";
      this.budget = small ? 48 : 96;
      this.frames = new Array(this.n).fill(null); this.state = new Array(this.n).fill(0); /* 0 none, 1 loading, 2 ready */
      this.resize(); new ResizeObserver(() => this.resize()).observe(this.canvas);
      if (reduce) return this;
      this.load(0); this.pump();
      const idle = window.requestIdleCallback || (f => setTimeout(f, 200));
      const fill = () => { for (let k = 0; k < this.n; k += 6) this.queue.add(k); this.pump(); };
      idle(fill);
      return this;
    }
    url(i) { return this.base + this.m.pattern.replace("{size}", this.size).replace("{i}", String(i).padStart(this.m.pad || 3, "0")); }
    load(i) {
      if (this.state[i]) return; this.state[i] = 1; this.inflight++;
      const img = new Image(); img.decoding = "async"; img.src = this.url(i);
      const done = bmp => { this.inflight--; if (bmp) { this.frames[i] = bmp; this.state[i] = 2; this.evict(); if (Math.abs(i - this.want) <= 2 || this.drawn < 0) this.draw(); } else { this.state[i] = 0; this.fail = (this.fail || 0) + 1; } this.pump(); };
      img.decode().then(() => ("createImageBitmap" in window ? createImageBitmap(img) : img)).then(done, () => done(null));
    }
    pump() {
      /* nearest to the playhead first */
      const order = [];
      for (let d = 0; d < 10; d++) { order.push(this.wrap(this.want + d), this.wrap(this.want - d)); }
      for (const i of order) { if (this.inflight >= this.max) return; if (!this.state[i]) this.load(i); }
      for (const i of this.queue) { if (this.inflight >= this.max) return; this.queue.delete(i); if (!this.state[i] && this.loaded() < this.budget) this.load(i); }
    }
    wrap(i) { return this.m && this.m.loop ? ((i % this.n) + this.n) % this.n : clamp(i, 0, this.n - 1); }
    loaded() { return this.state.reduce((a, s) => a + (s === 2 ? 1 : 0), 0); }
    evict() {
      let c = this.loaded(); if (c <= this.budget) return;
      const far = this.frames.map((f, i) => [i, f ? Math.abs(i - this.want) : -1]).filter(x => x[1] > 12).sort((a, b) => b[1] - a[1]);
      for (const [i] of far) { if (c <= this.budget) break; const f = this.frames[i]; if (f && f.close) f.close(); this.frames[i] = null; this.state[i] = 0; c--; }
    }
    resize() {
      const r = this.canvas.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2);
      const w = Math.round(r.width * d), h = Math.round(r.height * d);
      if (w && h && (w !== this.canvas.width || h !== this.canvas.height)) { this.canvas.width = w; this.canvas.height = h; this.drawn = -1; this.draw(); }
    }
    nearest(i) { for (let d = 0; d < this.n; d++) { const a = this.wrap(i - d), b = this.wrap(i + d); if (this.frames[a]) return a; if (this.frames[b]) return b; } return -1; }
    draw() {
      const i = this.nearest(this.want); if (i < 0 || (i === this.drawn)) return;
      const f = this.frames[i], cw = this.canvas.width, ch = this.canvas.height, fw = f.width, fh = f.height;
      const s = this.fit === "cover" ? Math.max(cw / fw, ch / fh) : Math.min(cw / fw, ch / fh) * (+(innerWidth < 760 && this.el.dataset.scaleS) || +this.el.dataset.scale || 1);
      const w = fw * s, h = fh * s;
      this.ctx.clearRect(0, 0, cw, ch);
      this.ctx.drawImage(f, (cw - w) / 2, (ch - h) / 2 + ch * (+this.el.dataset.dy || 0), w, h);
      this.drawn = i;
      if (this.poster && !this.poster.classList.contains("gone")) this.poster.classList.add("gone");
    }
    progress(p) {
      this.p = p;
      let q = p;
      /* a hold freezes the frame across its range; the rest of the range is stretched to use every frame */
      const held = this.holds.reduce((s, [a, b]) => s + (b - a), 0);
      if (held > 0 && held < 1) { let before = 0; for (const [a, b] of this.holds) if (p > b) before += b - a; else if (p > a) before += p - a; q = clamp((p - before) / (1 - held), 0, 1); }
      const want = Math.round(q * (this.n - 1));
      if (want !== this.want) { this.want = want; this.pump(); }
      this.draw();
      this.listeners.forEach(f => f(p));
    }
    on(f) { this.listeners.push(f); return this; }
  }

  /* drive each sequence from its section's scroll position */
  const all = [];
  function tick() {
    for (const s of all) {
      const r = s.el.getBoundingClientRect(), span = s.el.offsetHeight - innerHeight;
      if (r.bottom < -innerHeight || r.top > innerHeight * 2) continue;
      s.progress(clamp(-r.top / Math.max(1, span), 0, 1));
    }
  }
  let raf = 0; const onScroll = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; tick(); }); };
  addEventListener("scroll", onScroll, { passive: true }); addEventListener("resize", onScroll);

  window.CartunezSeq = {
    mount(el) { const s = new Sequence(el); all.push(s); s.init().then(() => tick()).catch(() => el.classList.add("seq-failed")); return s; },
    Sequence
  };
})();
