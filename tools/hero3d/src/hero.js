/* Cartunez first-screen mockups: one car, two lighting styles, moved by scroll.
   Car model: "Car Concept" by Eric Chadwick / Darmstadt Graphics Group, Khronos glTF Sample Assets, CC BY 4.0
   (based on a CC0 model by Unity Fan). Adapted: logos removed, plate replaced, simplified. */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sm = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const V = (a) => new THREE.Vector3().fromArray(a);

function tex(draw, w = 512, h = 512) {
  const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const radial = (stops) => tex((g, w, h) => { const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); stops.forEach(([o, c]) => r.addColorStop(o, c)); g.fillStyle = r; g.fillRect(0, 0, w, h); });

/* soft long strip lights, so the paint carries clean highlight lines */
function stripEnv(renderer, dark) {
  const s = new THREE.Scene(); s.background = new THREE.Color(dark ? 0x020203 : 0xbfc3c8);
  const box = (w, h, x, y, z, rx, ry, i, c = 0xffffff) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i), side: THREE.DoubleSide })); m.position.set(x, y, z); m.rotation.set(rx, ry, 0); s.add(m); };
  box(16, 0.7, 0, 6, 0, Math.PI / 2, 0, dark ? 5 : 3);
  box(16, 0.3, 0, 6, 2.6, Math.PI / 2, 0, dark ? 1.2 : 2);
  box(16, 0.3, 0, 6, -2.6, Math.PI / 2, 0, dark ? 1.2 : 2);
  box(8, 3, 9, 2, 0, 0, -Math.PI / 2, dark ? 0.25 : 1.4);
  box(8, 3, -9, 2, 0, 0, Math.PI / 2, dark ? 0.12 : 1.1);
  if (dark) box(10, 0.4, 0, 1.4, -9, 0, 0, 0.5, 0x40a0e0);
  box(30, 30, 0, -0.5, 0, Math.PI / 2, 0, 1, dark ? 0x050506 : 0xd9dcdf);
  const pm = new THREE.PMREMGenerator(renderer); const t = pm.fromScene(s, 0.03).texture; pm.dispose(); return t;
}

const STYLES = {
  /* Porsche-like white studio: side profile turning to the front */
  studio: {
    paint: { c: 0x8f1418, m: 0.5, r: 0.3 }, dark: false,
    keys: [[0, [11.5, 0.85, 0.12], [0, 1.02, 0.12], 24], [0.55, [9.2, 1.7, 5.9], [0, 0.95, 0.2], 24], [1, [5.6, 1.25, 8.9], [0, 0.85, 0.3], 24]],
    phoneKeys: [[0, [10.6, 2.0, 10.9], [0.25, 1.05, 0.2], 38], [0.55, [18.6, 1.8, 3.4], [0, 1.0, 0.1], 38], [1, [4.6, 1.4, 15.4], [0, 0.95, 0.4], 36]],
    lightsAt: 0.7
  },
  /* Apple-like dark cinema: a single spotlight, then the lamps wake up */
  cinema: {
    paint: { c: 0x15171a, m: 0.7, r: 0.24 }, dark: true,
    keys: [[0, [6.6, 0.95, 9.6], [-1.9, 0.95, 0.4], 26], [0.6, [4.4, 0.8, 7.6], [-1.0, 0.75, 1.2], 25], [1, [2.4, 0.7, 5.4], [0.2, 0.65, 1.8], 22]],
    phoneKeys: [[0, [7.4, 1.5, 11.8], [0, -0.35, 0.3], 38], [0.6, [5.0, 1.2, 9.0], [0, -0.1, 1.0], 36], [1, [3.0, 1.0, 6.6], [0.3, 0.9, 1.8], 32]],
    lightsAt: 0.25
  }
};

function lerpKeys(keys, u) {
  let i = 0; while (i < keys.length - 2 && u > keys[i + 1][0]) i++;
  const a = keys[i], b = keys[i + 1], t = sm(a[0], b[0], u);
  return { p: V(a[1]).lerp(V(b[1]), t), t: V(a[2]).lerp(V(b[2]), t), f: a[3] + (b[3] - a[3]) * t };
}

const VIEWS = {
  lighting: { p: [6.2, 0.95, 8.6], t: [0, 0.75, 0.6], f: 24, lights: 1 },
  audio: { p: [11.5, 0.85, 0.12], t: [0, 1.02, 0.12], f: 24, lights: 0 },
  interior: { p: [2.6, 3.2, 3.6], t: [0, 0.8, 0.1], f: 30, lights: 0.4, glass: 0.35 },
  exterior: { p: [7.6, 1.6, 7.8], t: [0, 0.85, 0.2], f: 24, lights: 0 },
  cameras: { p: [-6.4, 1.4, -8.6], t: [0, 0.8, -0.4], f: 24, lights: 0.6 }
};
function mount(host, opts = {}) {
  const S = STYLES[opts.style] || STYLES.studio;
  const phone = () => host.clientWidth / Math.max(1, host.clientHeight) < 0.9;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance", preserveDrawingBuffer: !!opts.still });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = S.dark ? 1.05 : 0.95;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0, 0);
  host.appendChild(renderer.domElement); renderer.domElement.setAttribute("aria-hidden", "true");

  const scene = new THREE.Scene();
  scene.environment = S.dark ? stripEnv(renderer, true) : (() => { const pm = new THREE.PMREMGenerator(renderer); const t = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose(); return t; })();
  scene.environmentIntensity = S.dark ? 1.1 : 0.9;
  const camera = new THREE.PerspectiveCamera(26, 1, 0.03, 80);

  let spot, cone, pool;
  if (S.dark) {
    spot = new THREE.SpotLight(0xffffff, 150, 16, 0.55, 0.65, 1.3); spot.position.set(0.2, 6.5, 0.6); spot.target.position.set(0, 0, 0.2);
    spot.castShadow = true; spot.shadow.mapSize.set(2048, 2048); spot.shadow.radius = 4; spot.shadow.bias = -0.0003; scene.add(spot, spot.target);
    const rim = new THREE.DirectionalLight(0x40a0e0, 0.5); rim.position.set(-5, 2, -5); scene.add(rim);
    /* the beam: a faint additive cone so the light reads in the haze */
    const cg = new THREE.ConeGeometry(3.7, 6.3, 64, 1, true); cg.translate(0, -3.15, 0);
    cone = new THREE.Mesh(cg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uA: { value: 0.11 } },
      vertexShader: `varying float vY; varying vec3 vN; varying vec3 vV; void main(){ vY = position.y; vec4 mv = modelViewMatrix*vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `uniform float uA; varying float vY; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(abs(dot(vN, vV)), 1.6); float h = smoothstep(-6.3, -1.0, vY)*(1.-smoothstep(-0.6,0.,vY)*.6); gl_FragColor = vec4(vec3(1.), f*h*uA); }` }));
    cone.position.set(0.2, 6.4, 0.6); scene.add(cone);
    pool = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.MeshBasicMaterial({ map: radial([[0, "rgba(255,255,255,.26)"], [0.45, "rgba(255,255,255,.08)"], [1, "rgba(255,255,255,0)"]]), transparent: true, depthWrite: false }));
    pool.rotation.x = -Math.PI / 2; pool.position.set(0, 0.001, 0.3); scene.add(pool);
  } else {
    const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(1.5, 8, 2); key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048); Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 16 }); key.shadow.radius = 9; key.shadow.bias = -0.0004; scene.add(key);
    const fill = new THREE.DirectionalLight(0xffffff, 0.6); fill.position.set(6, 1.5, 1); scene.add(fill);
    const rim = new THREE.DirectionalLight(0xcfe6ff, 0.6); rim.position.set(-6, 2, -3); scene.add(rim);
  }
  const catcher = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), new THREE.ShadowMaterial({ opacity: S.dark ? 0.85 : 0.32 }));
  catcher.rotation.x = -Math.PI / 2; catcher.position.y = 0.002; catcher.receiveShadow = true; scene.add(catcher);
  const contact = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 5.0), new THREE.MeshBasicMaterial({ map: radial([[0, "rgba(0,0,0,.75)"], [0.6, "rgba(0,0,0,.35)"], [1, "rgba(0,0,0,0)"]]), transparent: true, depthWrite: false, opacity: S.dark ? 1 : 0.55 }));
  contact.rotation.x = -Math.PI / 2; contact.position.y = 0.003; scene.add(contact);

  const paint = new THREE.MeshPhysicalMaterial({ color: S.paint.c, metalness: S.paint.m, roughness: S.paint.r, clearcoat: 1, clearcoatRoughness: 0.06 });
  const trim = new THREE.MeshPhysicalMaterial({ color: 0x0a0a0b, metalness: 0.4, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.05 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x090b0e, metalness: 0.2, roughness: 0.03, clearcoat: 1, transparent: true, opacity: 0.9, depthWrite: false });
  const lamps = { head: [], brake: [], signal: [] };
  const halos = [];
  const car = new THREE.Group(); scene.add(car);

  const ready = new Promise(res => {
    const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
    loader.load(opts.model || "../assets/models/car.glb", g => {
      g.scene.traverse(o => {
        if (!o.isMesh) return; o.castShadow = true;
        const n = (o.material && o.material.name) || "";
        if (/^Paint 1/.test(n)) o.material = paint;
        else if (/^Paint 2/.test(n)) o.material = trim;
        else if (n === "Glass") { o.material = glass; o.renderOrder = 2; o.castShadow = false; }
        else if (n === "Tireside") { o.material = o.material.clone(); o.material.map = null; o.material.normalMap = null; o.material.color.set(0x101113); o.material.roughness = 0.85; }
        else if (n === "Headlight") { o.material = o.material.clone(); lamps.head.push(o.material); }
        else if (n === "Brakelight") { o.material = o.material.clone(); lamps.brake.push(o.material); }
        else if (n === "Signallight") { o.material = o.material.clone(); lamps.signal.push(o.material); }
        if (o.material && o.material.iridescence) o.material.iridescence = 0;
      });
      g.scene.position.z = -0.24; car.add(g.scene);
      /* soft glow cards in front of each headlamp */
      const gt = radial([[0, "rgba(255,255,255,1)"], [0.25, "rgba(220,238,255,.5)"], [1, "rgba(200,230,255,0)"]]);
      [0.62, -0.62].forEach(x => { const m = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.7), new THREE.MeshBasicMaterial({ map: gt, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); m.position.set(x, 0.66, 2.08); scene.add(m); halos.push(m); });
      try { renderer.compile(scene, camera); } catch (e) {}
      host.classList.add("is-ready"); res(true);
    }, undefined, () => { host.classList.add("is-failed"); res(false); });
  });

  function size() {
    const w = host.clientWidth || 1, h = host.clientHeight || 1;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  size(); ("ResizeObserver" in window) ? new ResizeObserver(size).observe(host) : addEventListener("resize", size);

  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let u = 0, uTo = 0, last = performance.now(), t0 = performance.now();
  const setProgress = v => { uTo = clamp(v, 0, 1); if (still || opts.still) u = uTo; };
  let orbit = opts.orbit != null ? opts.orbit : null, view = null, vw = 0;
  const setOrbit = a => { orbit = a; };
  let vwTo = 0; const cam = { p: new THREE.Vector3(), t: new THREE.Vector3(), f: 24, L: 0, G: 0.9, init: false };
  const setView = name => { const v = VIEWS[name]; if (v) { view = v; vwTo = 1; } };
  const clearView = () => { vwTo = 0; };
  function frame() {
    const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
    u += (uTo - u) * (1 - Math.exp(-dt * 6));
    const snap = still || opts.still || orbit != null;
    let k = lerpKeys(phone() ? S.phoneKeys : S.keys, u), Lt = sm(S.lightsAt, Math.min(1, S.lightsAt + 0.35), u), Gt = 0.9;
    if (orbit != null) { const a = orbit * Math.PI / 180, R = opts.orbitR || 10.5; k = { p: new THREE.Vector3(Math.sin(a) * R, opts.orbitY || 1.3, Math.cos(a) * R), t: new THREE.Vector3(0, 0.62, 0), f: opts.orbitF || 22 }; }
    else if (view && vwTo) { k = { p: V(view.p).multiplyScalar(phone() ? 1.45 : 1), t: V(view.t), f: view.f }; Lt = view.lights || 0; Gt = view.glass || 0.9; }
    const e = snap ? 1 : 1 - Math.exp(-dt * 3.2);
    if (!cam.init) { cam.p.copy(k.p); cam.t.copy(k.t); cam.f = k.f; cam.L = Lt; cam.init = true; }
    cam.p.lerp(k.p, e); cam.t.lerp(k.t, e); cam.f += (k.f - cam.f) * e; cam.L += (Lt - cam.L) * e; cam.G += (Gt - cam.G) * e;
    const breathe = snap ? 0 : Math.sin((now - t0) / 2600) * 0.05;
    camera.position.copy(cam.p); camera.position.y += breathe * 0.4; camera.position.x += breathe;
    camera.fov = cam.f; camera.updateProjectionMatrix(); camera.lookAt(cam.t);
    let L = cam.L; glass.opacity = cam.G;
    if (opts.lights != null) L = opts.lights;
    lamps.head.forEach(m => m.emissiveIntensity = 0.25 + L * 9);
    lamps.brake.forEach(m => m.emissiveIntensity = 0.3 + L * 3);
    lamps.signal.forEach(m => m.emissiveIntensity = 0.1 + L * 2);
    halos.forEach(m => { m.material.opacity = L * (S.dark ? 0.9 : 0.35); m.lookAt(camera.position); });
    if (cone) cone.material.uniforms.uA.value = 0.11 * (1 - L * 0.35);
    renderer.render(scene, camera);
  }
  let raf = 0; const loop = () => { raf = requestAnimationFrame(loop); frame(); }; loop();
  return { ready, setProgress, setOrbit, setView, clearView, frame, renderer };
}
window.CartunezHero = { mount };
