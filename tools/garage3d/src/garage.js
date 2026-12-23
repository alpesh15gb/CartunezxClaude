/* Cartunez night garage: a procedural concept car in a dark studio.
   Original code for Cartunez. Scene ideas (studio softbox reflections, halo light, scroll-choreographed camera)
   are inspired by the MIT-licensed Dioramas project (github.com/blendi-remade/dioramas); no code or models copied. */
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (a, b, l, dt) => lerp(a, b, 1 - Math.exp(-l * dt));

/* 1D Catmull-Rom through sorted [u, y] points */
function curve(pts) {
  return u => {
    if (u <= pts[0][0]) return pts[0][1];
    if (u >= pts[pts.length - 1][0]) return pts[pts.length - 1][1];
    let i = 0; while (u > pts[i + 1][0]) i++;
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    const t = (u - p1[0]) / (p2[0] - p1[0]);
    const m1 = (p2[1] - p0[1]) / ((p2[0] - p0[0]) || 1) * (p2[0] - p1[0]);
    const m2 = (p3[1] - p1[1]) / ((p3[0] - p1[0]) || 1) * (p2[0] - p1[0]);
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * p1[1] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2[1] + (t3 - t2) * m2;
  };
}

/* loft a surface from section(u, v) -> [x, y, z]; groupOf(u, v) picks a material index per quad */
function loft(NU, NV, section, groupOf) {
  const pos = new Float32Array((NU + 1) * (NV + 1) * 3), uv = new Float32Array((NU + 1) * (NV + 1) * 2);
  let k = 0, m = 0;
  for (let i = 0; i <= NU; i++) for (let j = 0; j <= NV; j++) {
    const p = section(i / NU, j / NV); pos[k++] = p[0]; pos[k++] = p[1]; pos[k++] = p[2]; uv[m++] = i / NU; uv[m++] = j / NV;
  }
  const groups = [[], [], []];
  for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
    const a = i * (NV + 1) + j, b = a + NV + 1;
    const g = groupOf ? groupOf((i + 0.5) / NU, (j + 0.5) / NV) : 0;
    groups[g].push(a, a + 1, b, b, a + 1, b + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  const idx = []; let start = 0;
  groups.forEach((g, gi) => { if (g.length) { geo.addGroup(start, g.length, gi); idx.push(...g); start += g.length; } });
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/* make sure normals point away from the centre line */
function outward(geo) {
  const p = geo.attributes.position, n = geo.attributes.normal; let score = 0;
  for (let i = 0; i < p.count; i += 37) score += p.getY(i) > 0.9 ? Math.sign(n.getY(i)) : 0;
  if (score < 0) {
    const ix = geo.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; }
    geo.index.needsUpdate = true; geo.computeVertexNormals();
  }
  return geo;
}

function radialTexture(stops, size = 256) {
  const c = document.createElement("canvas"); c.width = c.height = size;
  const g = c.getContext("2d"), gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  stops.forEach(([o, col]) => gr.addColorStop(o, col)); g.fillStyle = gr; g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function mount(canvas, opts = {}) {
  const mobile = opts.mobile;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, powerPreference: "high-performance", alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 1.75));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const BG = new THREE.Color(0x050608);
  scene.background = BG;
  scene.fog = new THREE.Fog(BG, 10, 26);
  const camera = new THREE.PerspectiveCamera(mobile ? 46 : 34, 1, 0.1, 80);

  /* studio environment: softboxes, halo ring and brand-coloured rim panels, baked once */
  {
    const env = new THREE.Scene(); env.background = new THREE.Color(0x020203);
    const panel = (w, h, col, s, pos, rot) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(s), side: THREE.DoubleSide })); m.position.set(...pos); if (rot) m.rotation.set(...rot); env.add(m); };
    panel(9, 1.1, 0xffffff, 2.2, [0, 6, 0], [Math.PI / 2, 0, 0]);
    panel(9, 0.5, 0xffffff, 1.4, [0, 5.6, 2.2], [Math.PI / 2, 0, 0]);
    panel(9, 0.5, 0xffffff, 1.4, [0, 5.6, -2.2], [Math.PI / 2, 0, 0]);
    panel(0.35, 3.5, 0xffffff, 3.5, [6, 2.2, 3], [0, -Math.PI / 2.6, 0]);
    panel(0.35, 3.5, 0xffffff, 3.5, [-6, 2.2, -3], [0, Math.PI / 2.6, 0]);
    panel(7, 1.4, 0x5bbcf8, 1.6, [0, 1.2, 8], [0, Math.PI, 0]);
    panel(7, 1.4, 0xd0262d, 1.4, [0, 1.2, -8]);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.06, 8, 96), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffffff).multiplyScalar(2.5) }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 3.6; env.add(ring);
    const pm = new THREE.PMREMGenerator(renderer);
    scene.environment = pm.fromScene(env, 0.03).texture;
    scene.environmentIntensity = 1.0;
    pm.dispose();
  }

  /* ---------- the car ---------- */
  const L = 4.5, X0 = -2.25, WB = 1.36, WR = 0.34, TRACK = 0.86;
  const top = curve([[0, 0.6], [0.025, 0.8], [0.06, 0.9], [0.14, 0.955], [0.3, 0.975], [0.55, 0.97], [0.72, 0.955], [0.8, 0.93], [0.88, 0.885], [0.945, 0.805], [0.985, 0.69], [1, 0.57]]);
  const botBase = curve([[0, 0.42], [0.03, 0.31], [0.08, 0.235], [0.5, 0.215], [0.92, 0.235], [0.97, 0.3], [1, 0.42]]);
  const hwF = curve([[0, 0.7], [0.025, 0.84], [0.07, 0.9], [0.2, 0.925], [0.5, 0.93], [0.8, 0.92], [0.92, 0.885], [0.97, 0.81], [0.995, 0.64], [1, 0.52]]);
  const wheelU = [(-WB - X0) / L, (WB - X0) / L];
  const arch = x => { let a = -1; [-WB, WB].forEach(c => { const dx = Math.abs(x - c), r = 0.43; a = Math.max(a, dx < r ? WR + Math.sqrt(r * r - dx * dx) : WR - (dx - r) * 3); }); return a; };
  const smax = (a, b, k) => 0.5 * (a + b + Math.sqrt((a - b) * (a - b) + k * k));
  const bot = u => smax(botBase(u), arch(X0 + u * L), 0.14);
  const capF = u => { const e = 0.03; if (u < e) return Math.sqrt(Math.max(0.0004, 1 - Math.pow(1 - u / e, 2))); if (u > 1 - e) return Math.sqrt(Math.max(0.0004, 1 - Math.pow(1 - (1 - u) / e, 2))); return 1; };

  const se = (s, n) => Math.sign(s) * Math.pow(Math.abs(s), 2 / n);
  const bodySection = (u, v) => {
    const x = X0 + u * L, cap = capF(u), yt = top(u), yb = bot(u);
    const yc = (yt + yb) / 2, hh = (yt - yb) / 2 * cap, w = hwF(u) * cap;
    const th = v * Math.PI * 2 - Math.PI / 2, c = Math.cos(th), s = Math.sin(th);
    const sy = se(s, s > 0 ? 3.4 : 5), sz = se(c, 4.2);
    const tum = 1 - 0.13 * smooth(0.25, 1, sy) - 0.06 * smooth(0.45, 1, -sy);
    return [x, yc + hh * sy, w * sz * tum];
  };

  const paint = new THREE.MeshPhysicalMaterial({ color: 0x0c0d10, metalness: 0.55, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 0.75 });
  const trimBlack = new THREE.MeshPhysicalMaterial({ color: 0x050506, metalness: 0.2, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.05 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x07090c, metalness: 0.25, roughness: 0.03, clearcoat: 1, clearcoatRoughness: 0.02, transparent: true, opacity: 0.94, depthWrite: false });
  const matte = new THREE.MeshStandardMaterial({ color: 0x0a0a0b, roughness: 0.9, metalness: 0 });

  const car = new THREE.Group(); scene.add(car);
  const body = new THREE.Mesh(outward(loft(220, 72, bodySection)), paint); car.add(body);

  /* greenhouse with roof, pillars and glass */
  const ua = 0.165, ub = 0.755;
  const roofF = curve([[ua, top(ua) - 0.03], [0.22, 1.06], [0.3, 1.25], [0.4, 1.355], [0.5, 1.375], [0.57, 1.35], [0.625, 1.25], [0.69, 1.08], [ub, top(ub) - 0.03]]);
  const cabinSection = (u, v) => {
    const bu = ua + u * (ub - ua), x = X0 + bu * L;
    const endT = Math.min(u, 1 - u), tuck = 1 - smooth(0, 0.06, endT);
    const base = top(bu) - 0.03 - 0.1 * tuck, hgt = Math.max(roofF(bu) - base, 0.0006);
    const th = v * Math.PI * 2 - Math.PI / 2, c = Math.cos(th), s = Math.sin(th);
    const sy = se(s, 3.2), sz = se(c, 3.4), t = (sy + 1) / 2;
    const w = hwF(bu) * lerp(0.86, 0.6, Math.pow(t, 0.8)) * (1 - 0.25 * tuck);
    return [x, base + t * hgt, w * sz];
  };
  const cabinGroup = (u, v) => {
    const bu = ua + u * (ub - ua), th = v * Math.PI * 2 - Math.PI / 2, s = Math.sin(th), c = Math.abs(Math.cos(th));
    const t = (se(s, 3.2) + 1) / 2;
    if (t < 0.12) return 1;
    if (t > 0.86 && bu > 0.3 && bu < 0.6) return 1;                     /* roof panel */
    if (bu > 0.6 && bu < 0.72 && c > 0.83 && t > 0.2) return 1;         /* A-pillars */
    if (Math.abs(bu - 0.47) < 0.012 && c > 0.7) return 1;               /* B-pillars */
    if (bu < 0.3 && c > 0.8 && t > 0.2) return 1;                       /* C-pillars */
    return 0;
  };
  const cabin = new THREE.Mesh(outward(loft(140, 72, cabinSection, cabinGroup)), [glass, paint]);
  cabin.renderOrder = 2; car.add(cabin);

  /* chassis tub and dark wheel wells so you never see through the arches */
  const tub = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.5, 1.3), matte); tub.position.y = 0.47; car.add(tub);
  const wells = [];
  [-WB, WB].forEach(x => [-1, 1].forEach(sd => {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.435, 0.435, 0.34, 40, 1, true, 0, Math.PI), new THREE.MeshStandardMaterial({ color: 0x030303, roughness: 1, side: THREE.BackSide }));
    w.rotation.x = Math.PI / 2; w.rotation.y = Math.PI / 2; w.position.set(x, WR, sd * (TRACK - 0.07)); car.add(w); wells.push(w);
  }));

  /* wheels: rounded tyre, ten-spoke machined rim, red callipers */
  const tyreGeo = (() => {
    const pts = [], R = WR, W = 0.13, r = 0.045, rin = 0.22;
    pts.push(new THREE.Vector2(rin, -W));
    for (let i = 0; i <= 8; i++) { const a = -Math.PI / 2 + i / 8 * Math.PI / 2; pts.push(new THREE.Vector2(R - r + Math.cos(a) * r, -W + r + Math.sin(a) * r)); }
    for (let i = 0; i <= 8; i++) { const a = i / 8 * Math.PI / 2; pts.push(new THREE.Vector2(R - r + Math.cos(a) * r, W - r + Math.sin(a) * r)); }
    pts.push(new THREE.Vector2(rin, W));
    const g = new THREE.LatheGeometry(pts, 64); g.rotateX(Math.PI / 2); return g;
  })();
  const tyreMat = new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.82, metalness: 0 });
  const rimMat = new THREE.MeshPhysicalMaterial({ color: 0xb9bdc4, metalness: 1, roughness: 0.22, clearcoat: 0.6 });
  const rimDark = new THREE.MeshStandardMaterial({ color: 0x15171a, metalness: 0.9, roughness: 0.35 });
  const caliperMat = new THREE.MeshPhysicalMaterial({ color: 0xc81e26, metalness: 0.3, roughness: 0.35, clearcoat: 1 });
  const wheels = [];
  [-WB, WB].forEach(x => [-1, 1].forEach(sd => {
    const g = new THREE.Group(); g.position.set(x, WR, sd * TRACK);
    g.add(new THREE.Mesh(tyreGeo, tyreMat));
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.225, 0.225, 0.22, 48, 1, true), rimDark); barrel.rotation.x = Math.PI / 2; g.add(barrel);
    const face = new THREE.Group(); face.position.z = sd * 0.1;
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.225, 0.012, 8, 64), rimMat); face.add(lip);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.04, 24), rimMat); hub.rotation.x = Math.PI / 2; face.add(hub);
    for (let i = 0; i < 10; i++) {
      const sp = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.022, 0.03), rimMat);
      const a = i / 10 * Math.PI * 2 + (i % 2 ? 0.07 : -0.07); sp.position.set(Math.cos(a) * 0.13, Math.sin(a) * 0.13, 0); sp.rotation.z = a; face.add(sp);
    }
    g.add(face);
    const cal = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.09, 0.07, 2, 0.02), caliperMat);
    cal.position.set(x > 0 ? 0.12 : -0.12, 0.08, sd * 0.03); cal.rotation.z = x > 0 ? -0.5 : 0.5; g.add(cal);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.02, 40), new THREE.MeshStandardMaterial({ color: 0x55585e, metalness: 0.9, roughness: 0.45 }));
    disc.rotation.x = Math.PI / 2; disc.position.z = sd * 0.0; g.add(disc);
    if (sd < 0) g.children.forEach(ch => { if (ch !== g.children[0]) {} });
    car.add(g); wheels.push(g);
  }));

  /* hug points onto the body surface with rays */
  const ray = new THREE.Raycaster();
  body.updateMatrixWorld(true);
  const hug = (dir, y, z, off = 0.006) => {
    ray.set(new THREE.Vector3(dir * 4, y, z), new THREE.Vector3(-dir, 0, 0));
    const h = ray.intersectObject(body, false)[0];
    if (!h) return null;
    const n = h.face.normal.clone().transformDirection(body.matrixWorld);
    return h.point.clone().addScaledVector(n, off);
  };
  const hugSide = (x, y, sd, off = 0.006) => {
    ray.set(new THREE.Vector3(x, y, sd * 4), new THREE.Vector3(0, 0, -sd));
    const h = ray.intersectObject(body, false)[0];
    if (!h) return null;
    const n = h.face.normal.clone().transformDirection(body.matrixWorld);
    return h.point.clone().addScaledVector(n, off);
  };

  /* light strips made of short segments so they can switch on in a sweep */
  const strips = [];
  function strip(points, color, radius, order) {
    const cv = new THREE.CatmullRomCurve3(points.filter(Boolean), false, "centripetal");
    const N = 26, segs = [];
    for (let i = 0; i < N; i++) {
      const a = i / N, b = (i + 1) / N, pts = [];
      for (let k = 0; k <= 4; k++) pts.push(cv.getPoint(lerp(a, b, k / 4)));
      const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color), toneMapped: true });
      const mesh = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 4, radius, 6, false), m);
      const key = order === "center" ? Math.abs(a + 0.5 / N - 0.5) * 2 : a;
      car.add(mesh); segs.push({ m, key, base: new THREE.Color(color) });
    }
    strips.push(segs); return segs;
  }
  const drlPts = [];
  for (let i = 0; i <= 16; i++) { const t = i / 16 * 2 - 1; drlPts.push(hug(1, 0.705 - 0.04 * t * t, 0.78 * t)); }
  const drlL = [hug(1, 0.705 - 0.04, -0.78), hug(1, 0.64, -0.8), hug(1, 0.58, -0.76)];
  const drlR = [hug(1, 0.705 - 0.04, 0.78), hug(1, 0.64, 0.8), hug(1, 0.58, 0.76)];
  const DRL = new THREE.Color(0xeaf6ff).multiplyScalar(1);
  const drl = strip(drlPts, DRL, 0.011, "center");
  const fangL = strip(drlL, DRL, 0.011, "line"), fangR = strip(drlR, DRL, 0.011, "line");
  const tailPts = []; for (let i = 0; i <= 16; i++) { const t = i / 16 * 2 - 1; tailPts.push(hug(-1, 0.865 + 0.012 * (1 - t * t), 0.86 * t)); }
  const tail = strip(tailPts, 0xff2a33, 0.013, "center");
  const lowPts = []; for (let i = 0; i <= 8; i++) { const t = i / 8 * 2 - 1; lowPts.push(hug(-1, 0.42, 0.62 * t)); }
  const tailLow = strip(lowPts, 0xff2a33, 0.006, "center");
  /* side character line in red: a thin accent along the sill, the Cartunez red */
  const sill = []; for (let i = 0; i <= 18; i++) { const x = lerp(-0.85, 0.85, i / 18); sill.push(hugSide(x, 0.33, 1, 0.004)); }
  const sillR = strip(sill, 0xd0262d, 0.005, "line");
  const sill2 = []; for (let i = 0; i <= 18; i++) { const x = lerp(-0.85, 0.85, i / 18); sill2.push(hugSide(x, 0.33, -1, 0.004)); }
  const sillL = strip(sill2, 0xd0262d, 0.005, "line");

  
  /* lip spoiler on the rear deck */
  const spoiler = new THREE.Mesh(new RoundedBoxGeometry(0.13, 0.022, 1.25, 3, 0.01), trimBlack);
  { const y = top(0.03); spoiler.position.set(X0 + 0.035 * L, y + 0.012, 0); spoiler.rotation.z = 0.18; car.add(spoiler); }

  
  /* interior: dash, seats, wheel and ambient strips you can see when the glass clears */
  const interior = new THREE.Group(); car.add(interior);
  const leather = new THREE.MeshStandardMaterial({ color: 0x161619, roughness: 0.6, metalness: 0.05 });
  const dash = new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.12, 1.3, 3, 0.04), leather); dash.position.set(0.74, 0.9, 0); interior.add(dash);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.13), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x5bbcf8).multiplyScalar(0.6) }));
  screen.position.set(0.56, 1.0, 0); screen.rotation.y = -Math.PI / 2; screen.rotation.x = 0; interior.add(screen);
  [-0.36, 0.36].forEach(z => {
    const seat = new THREE.Mesh(new RoundedBoxGeometry(0.45, 0.14, 0.44, 3, 0.05), leather); seat.position.set(0.05, 0.66, z); interior.add(seat);
    const back = new THREE.Mesh(new RoundedBoxGeometry(0.12, 0.52, 0.42, 3, 0.05), leather); back.position.set(-0.2, 0.95, z); back.rotation.z = -0.22; interior.add(back);
  });
  const rear = new THREE.Mesh(new RoundedBoxGeometry(0.4, 0.14, 1.2, 3, 0.05), leather); rear.position.set(-0.75, 0.68, 0); interior.add(rear);
  const steer = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.018, 10, 40), leather); steer.position.set(0.58, 1.02, -0.36); steer.rotation.y = Math.PI / 2; steer.rotation.x = 0; steer.rotation.z = 0.35; interior.add(steer);
  const console_ = new THREE.Mesh(new RoundedBoxGeometry(0.9, 0.12, 0.16, 3, 0.04), leather); console_.position.set(0.25, 0.74, 0); interior.add(console_);
  const ambMats = [];
  const amb = (len, x, y, z, ry = 0) => { const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x5bbcf8) }); const s = new THREE.Mesh(new THREE.BoxGeometry(len, 0.008, 0.008), m); s.position.set(x, y, z); s.rotation.y = ry; interior.add(s); ambMats.push(m); };
  amb(1.3, 0.64, 0.93, 0, Math.PI / 2); amb(1.2, 0.1, 0.88, 0.56); amb(1.2, 0.1, 0.88, -0.56); amb(0.8, 0.25, 0.81, 0.09); amb(0.8, 0.25, 0.81, -0.09);
  /* door speakers */
  const spkMats = [];
  [-0.74, 0.74].forEach(z => [0.42, -0.62].forEach(x => {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.008, 8, 32), new THREE.MeshBasicMaterial({ color: 0x5bbcf8 }));
    ring.position.set(x, 0.62, z * 0.78); ring.rotation.y = 0; interior.add(ring); spkMats.push(ring.material);
  }));
  interior.visible = true;

  /* ---------- detailed model ----------
     "Car Concept" by Eric Chadwick / Darmstadt Graphics Group, from the Khronos glTF Sample Assets,
     licensed CC BY 4.0, based on a CC0 model by Unity Fan. Changed for Cartunez: logos removed,
     plate replaced, paint recoloured, geometry simplified and compressed. */
  const proc = [body, cabin, tub, spoiler, interior, ...wells, ...wheels];
  strips.forEach(segs => segs.forEach(sg => proc.push(car.children.find(c => c.material === sg.m))));
  proc.forEach(o => { if (o) o.visible = false; });
  const model = new THREE.Group(); model.rotation.y = Math.PI / 2; model.position.x = -0.15; car.add(model);
  const lamps = { head: [], brake: [], signal: [], dash: [] };
  const paintB = new THREE.MeshPhysicalMaterial({ color: 0x0b0c0f, metalness: 0.6, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 0.8 });
  const paintR = new THREE.MeshPhysicalMaterial({ color: 0xa8121a, metalness: 0.45, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 0.8 });
  let modelOn = 0;
  const ready = new Promise(res => {
    const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
    loader.load(opts.model || "assets/models/car.glb", g => {
      g.scene.traverse(o => {
        if (!o.isMesh) return;
        const n = (o.material && o.material.name) || "";
        if (/^Paint [12]/.test(n)) {
          const red = /^Paint 2/.test(n), m = o.material.clone();
          m.color.set(red ? 0x9e1119 : 0x0a0b0d); m.metalness = red ? 0.5 : 0.65; m.roughness = Math.max(m.roughness, 0.38);
          if (m.clearcoat !== undefined) { m.clearcoat = 0.8; m.clearcoatRoughness = 0.14; }
          if (m.iridescence) m.iridescence = 0; o.material = m;
        }
        else if (n === "Glass") { o.material = glass; o.renderOrder = 2; }
        else if (n === "Headlight") { o.material = o.material.clone(); lamps.head.push(o.material); }
        else if (n === "Brakelight") { o.material = o.material.clone(); lamps.brake.push(o.material); }
        else if (n === "Signallight") { o.material = o.material.clone(); lamps.signal.push(o.material); }
        else if (n === "Dashboard") { lamps.dash.push(o.material); }
        if (o.material && o.material.envMapIntensity !== undefined && o.material !== glass) o.material.envMapIntensity = Math.min(o.material.envMapIntensity, 0.9);
      });
      model.add(g.scene);
      try { renderer.compile(scene, camera); } catch (e) {}
      res(true);
    }, undefined, () => { proc.forEach(o => { if (o) o.visible = true; }); res(false); });
  });

  /* ---------- the studio ---------- */
  const floorSize = 60;
  const reflector = new Reflector(new THREE.PlaneGeometry(floorSize, floorSize), { textureWidth: 512, textureHeight: 512, color: 0x9a9a9a, multisample: mobile ? 0 : 4 });
  reflector.rotation.x = -Math.PI / 2; scene.add(reflector);
  const floorTop = new THREE.Mesh(new THREE.PlaneGeometry(floorSize, floorSize), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: { uBg: { value: BG.clone() } },
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `uniform vec3 uBg; varying vec3 vW;
      float h(vec2 p){ return fract(sin(dot(p, vec2(41.3,289.1)))*43758.5); }
      void main(){ float d = length(vW.xz*vec2(.8,1.)); float a = mix(.62, 1., smoothstep(2.2, 9., d));
        float n = h(floor(vW.xz*90.))*.06; a = clamp(a + n - .03, 0., 1.);
        gl_FragColor = vec4(uBg, a); }`
  }));
  floorTop.rotation.x = -Math.PI / 2; floorTop.position.y = 0.002; scene.add(floorTop);

  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 2.6), new THREE.MeshBasicMaterial({ map: radialTexture([[0, "rgba(0,0,0,.95)"], [0.55, "rgba(0,0,0,.75)"], [1, "rgba(0,0,0,0)"]]), transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.004; scene.add(shadow);

  const glowTex = radialTexture([[0, "rgba(255,255,255,1)"], [0.35, "rgba(255,255,255,.45)"], [1, "rgba(255,255,255,0)"]]);
  const under = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 2.5), new THREE.MeshBasicMaterial({ map: glowTex, color: 0x5bbcf8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  under.rotation.x = -Math.PI / 2; under.position.y = 0.006; scene.add(under);

  const ringMat = new THREE.MeshBasicMaterial({ color: 0x2a2f36, transparent: true, opacity: 0.9 });
  const turn = new THREE.Mesh(new THREE.RingGeometry(3.36, 3.38, 160), ringMat); turn.rotation.x = -Math.PI / 2; turn.position.y = 0.007; scene.add(turn);
  const turn2 = new THREE.Mesh(new THREE.RingGeometry(3.6, 3.605, 160), new THREE.MeshBasicMaterial({ color: 0x1a1d22 })); turn2.rotation.x = -Math.PI / 2; turn2.position.y = 0.007; scene.add(turn2);

  /* halo light overhead */
  const haloMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffffff) });
  const halo = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.035, 12, 160), haloMat); halo.rotation.x = Math.PI / 2; halo.position.y = 4.8; scene.add(halo); if (mobile) halo.visible = false;

  /* light cone from the halo, with dust in it */
  const beamMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: { uI: { value: 0.0 }, uT: { value: 0 } },
    vertexShader: `varying float vY; varying vec3 vN; varying vec3 vV; void main(){ vY = uv.y; vec4 w = modelMatrix*vec4(position,1.); vN = normalize(mat3(modelMatrix)*normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `uniform float uI; varying float vY; varying vec3 vN; varying vec3 vV;
      void main(){ float e = 1. - abs(dot(normalize(vN), normalize(vV))); float a = pow(e, 2.2) * smoothstep(0., .9, vY) * (.35 + .65*vY);
        gl_FragColor = vec4(vec3(.82,.9,1.)*a*uI, 1.); }`
  });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.3, 3.6, 96, 1, true), beamMat); beam.position.y = 1.8; beam.visible = false; scene.add(beam);
  const DN = mobile ? 260 : 520, dpos = new Float32Array(DN * 3), dsp = new Float32Array(DN);
  for (let i = 0; i < DN; i++) { const r = Math.sqrt(Math.random()) * 3.1, a = Math.random() * Math.PI * 2; dpos[i * 3] = Math.cos(a) * r; dpos[i * 3 + 1] = Math.random() * 3.5; dpos[i * 3 + 2] = Math.sin(a) * r; dsp[i] = 0.02 + Math.random() * 0.05; }
  const dgeo = new THREE.BufferGeometry(); dgeo.setAttribute("position", new THREE.BufferAttribute(dpos, 3));
  const dust = new THREE.Points(dgeo, new THREE.PointsMaterial({ size: 0.018, map: glowTex, color: 0xcfe3ff, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }));
  scene.add(dust);

  /* real lights for the diffuse parts */
  scene.add(new THREE.AmbientLight(0xffffff, 0.08));
  const key = new THREE.SpotLight(0xffffff, 8, 16, 0.75, 0.9, 1.4); key.position.set(1.5, 7, 2.5); key.target.position.set(0, 0, 0); scene.add(key, key.target);
  const rimB = new THREE.PointLight(0x5bbcf8, 0, 6, 2); rimB.position.set(0, 0.25, 0); scene.add(rimB);

  /* ---------- post ---------- */
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.5, 0.42, 0.9);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  /* ---------- camera choreography ---------- */
  const SHOTS = mobile ? [
    { p: [4.9, 1.7, 6.4], t: [0.25, 1.5, 0] },
    { p: [5.2, 1.1, 3.4], t: [1.6, 0.65, 0.2] },
    { p: [0.3, 1.0, 7.6], t: [0, 0.6, 0] },
    { p: [1.6, 3.2, 5.2], t: [0.0, 0.8, 0] },
    { p: [-5.8, 1.5, 4.4], t: [-0.6, 0.6, 0] },
    { p: [6.6, 2.8, -6.2], t: [0, 0.6, 0] }
  ] : [
    { p: [3.9, 1.15, 6.9], t: [0.15, 0.95, 0] },
    { p: [4.7, 1.05, 2.7], t: [1.7, 0.66, 0.25] },
    { p: [0.25, 0.85, 6.4], t: [0, 0.58, 0] },
    { p: [2.4, 2.1, 4.6], t: [0.05, 0.75, 0] },
    { p: [-5.2, 1.35, 3.9], t: [-0.5, 0.62, 0] },
    { p: [6.0, 2.6, -5.6], t: [0, 0.6, 0] }
  ];
  const pCurve = new THREE.CatmullRomCurve3(SHOTS.map(s => new THREE.Vector3(...s.p)), false, "centripetal");
  const tPts = SHOTS.map(s => new THREE.Vector3(...s.t));
  const camPos = new THREE.Vector3(), camTgt = new THREE.Vector3(), tmp = new THREE.Vector3();
  const state = { prog: 0, sp: 0, lights: 0, lightsT: 0, igniteAt: -1, interior: 0, interiorT: 0, mx: 0, my: 0, smx: 0, smy: 0, time: 0, running: false, intro: 0 };

  const shotAt = s => {
    const n = SHOTS.length - 1, f = clamp(s, 0, n), i = Math.min(Math.floor(f), n - 1), fr = f - i;
    const e = smooth(0.12, 0.88, fr), u = (i + e) / n;
    pCurve.getPointAt ? camPos.copy(pCurve.getPoint(u)) : 0;
    camTgt.copy(tPts[i]).lerp(tPts[i + 1], e);
  };

  /* ---------- anchors for the HTML hotspots ---------- */
  const ANCH = {
    lighting: { p: new THREE.Vector3(2.05, 0.66, 0.5), n: new THREE.Vector3(1, 0, 0.4) },
    exterior: { p: new THREE.Vector3(-1.72, 0.98, 0.45), n: new THREE.Vector3(-0.3, 1, 0.3) },
    audio: { p: new THREE.Vector3(0.25, 0.6, 0.98), n: new THREE.Vector3(0, 0, 1) },
    interior: { p: new THREE.Vector3(0.35, 1.0, -0.2), n: new THREE.Vector3(0.3, 1, 0) },
    cameras: { p: new THREE.Vector3(-2.06, 0.42, 0), n: new THREE.Vector3(-1, 0.2, 0) }
  };
  const vp = new THREE.Vector3();
  function anchors() {
    const w = canvas.clientWidth, h = canvas.clientHeight, out = {};
    for (const k in ANCH) {
      vp.copy(ANCH[k].p).project(camera);
      const facing = tmp.copy(camera.position).sub(ANCH[k].p).normalize().dot(ANCH[k].n.clone().normalize());
      out[k] = { x: (vp.x * 0.5 + 0.5) * w, y: (-vp.y * 0.5 + 0.5) * h, on: vp.z < 1 && facing > -0.05 };
    }
    return out;
  }

  /* ---------- loop ---------- */
  const clock = new THREE.Clock();
  let raf = 0, visible = true, w0 = 0, h0 = 0;
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h || (w === w0 && h === h0)) return; w0 = w; h0 = h;
    renderer.setSize(w, h, false); composer.setSize(w, h);
    const pr = renderer.getPixelRatio();
    reflector.getRenderTarget().setSize(Math.round(w * pr * 0.45), Math.round(h * pr * 0.45));
    bloom.resolution.set(w * 0.5, h * 0.5);
    camera.aspect = w / h;
    camera.fov = (mobile ? 46 : 34) * (w / h < 1 ? 1.25 : 1);
    camera.updateProjectionMatrix();
  }
  function frame() {
    raf = 0; if (!visible) return;
    const dt = Math.min(clock.getDelta(), 0.05); state.time += dt;
    resize();
    state.sp = damp(state.sp, state.prog, 4.5, dt);
    state.intro = damp(state.intro, 1, 1.1, dt);
    shotAt(state.sp);
    /* intro: start a little further out and settle in */
    camPos.multiplyScalar(1 + (1 - state.intro) * 0.35);
    state.smx = damp(state.smx, state.mx, 3, dt); state.smy = damp(state.smy, state.my, 3, dt);
    tmp.set(-state.smy * 0.12, 0, 0);
    camera.position.copy(camPos);
    camera.position.addScaledVector(new THREE.Vector3().crossVectors(camera.up, tmp.copy(camTgt).sub(camPos).normalize()).normalize(), -state.smx * 0.35);
    camera.position.y += state.smy * 0.18;
    camera.lookAt(camTgt);

    /* lights: sweep on when ignited */
    state.lights = damp(state.lights, state.lightsT, 2.4, dt);
    const since = state.igniteAt < 0 ? -1 : state.time - state.igniteAt;
    const flick = since >= 0 && since < 0.5 ? (Math.sin(since * 60) > 0 ? 1 : 0.25) : 1;
    strips.forEach((segs, si) => segs.forEach(s => {
      const on = since < 0 ? 0 : smooth(s.key * 0.7, s.key * 0.7 + 0.18, since * 1.1);
      const isRed = si >= 3 && si <= 4, isSill = si >= 5;
      const idle = isSill ? 0.25 : 0.06;
      const peak = isSill ? 2.2 : isRed ? 5 : 7;
      const v = lerp(idle, peak, on * flick * state.lights);
      s.m.color.copy(s.base).multiplyScalar(v);
    }));
    const lon = since < 0 ? 0 : smooth(0, 0.6, since) * flick * state.lights;
    lamps.head.forEach(m => m.emissiveIntensity = lerp(0.15, 9, lon));
    lamps.brake.forEach(m => m.emissiveIntensity = lerp(0.25, 5, since < 0 ? 0 : smooth(0.3, 1.0, since) * state.lights));
    lamps.signal.forEach(m => m.emissiveIntensity = lerp(0.1, 3, since < 0 ? 0 : smooth(0.5, 1.2, since) * state.lights));
    modelOn = damp(modelOn, model.children.length ? 1 : 0, 2.5, dt);
    const hal = lerp(0.7, 1.8, state.lights) * (since >= 0 && since < 0.35 ? (Math.sin(since * 80) > 0 ? 1 : 0.4) : 1);
    haloMat.color.setScalar(hal);
    beamMat.uniforms.uI.value = lerp(0.015, 0.07, state.lights);
    under.material.opacity = 0.3 * state.lights * smooth(0.2, 1.2, since);
    under.material.color.setHSL(0.56 + Math.sin(state.time * 0.25) * 0.015, 0.9, 0.55);
    rimB.intensity = 3 * state.lights;
    key.intensity = lerp(5, 11, state.lights);
    ringMat.color.setRGB(lerp(0.16, 0.36, state.lights), lerp(0.18, 0.4, state.lights), lerp(0.21, 0.46, state.lights));

    /* interior reveal near the audio shot */
    const near = 1 - smooth(0.35, 0.9, Math.abs(state.sp - 3));
    state.interior = damp(state.interior, Math.max(near, state.interiorT), 3, dt);
    glass.opacity = lerp(0.94, 0.28, state.interior);
    const a = lerp(0.05, 2.4, state.interior);
    ambMats.forEach(m => m.color.set(0x5bbcf8).multiplyScalar(a));
    spkMats.forEach(m => m.color.set(0x5bbcf8).multiplyScalar(lerp(0.2, 2.4, state.interior) * (1 + 0.25 * Math.sin(state.time * 9))));

    /* dust drifts */
    const p = dgeo.attributes.position.array;
    for (let i = 0; i < DN; i++) { p[i * 3 + 1] += dsp[i] * dt; if (p[i * 3 + 1] > 3.5) p[i * 3 + 1] = 0; }
    dgeo.attributes.position.needsUpdate = true;
    dust.material.opacity = lerp(0.18, 0.42, state.lights);

    composer.render(dt);
    if (opts.onFrame) opts.onFrame(anchors());
    if (state.running) raf = requestAnimationFrame(frame);
  }

  const api = {
    start() { if (state.running) return; state.running = true; clock.getDelta(); raf = requestAnimationFrame(frame); },
    stop() { state.running = false; if (raf) cancelAnimationFrame(raf); raf = 0; },
    setProgress(s) { state.prog = s; },
    setPointer(x, y) { state.mx = x; state.my = y; },
    ignite() { if (state.igniteAt >= 0) return; state.lightsT = 1; state.igniteAt = state.time; },
    get lit() { return state.igniteAt >= 0; },
    setVisible(v) { visible = v; if (v && state.running && !raf) { clock.getDelta(); raf = requestAnimationFrame(frame); } },
    renderOnce() { const r = state.running; state.running = false; visible = true; frame(); state.running = r; },
    ready, shots: SHOTS.length, dbg: { interior, cabin, body, beam, halo, dust, under, key, bloom, scene },
    renderer
  };
  /* compile shaders up front so the first scroll doesn't stutter */
  resize(); renderer.compile(scene, camera);
  return api;
}


/* Interactive particle sphere: drag to spin, scroll to breathe and scatter. Original code for Cartunez. */
export function sphere(canvas, opts = {}) {
  const mobile = opts.mobile;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 50); camera.position.set(0, 0, 6.2);
  const N = mobile ? 5200 : 11000;
  const pos = new Float32Array(N * 3), dir = new Float32Array(N * 3), rnd = new Float32Array(N), band = new Float32Array(N);
  const g = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < N; i++) {
    const y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y), th = g * i;
    const x = Math.cos(th) * r, z = Math.sin(th) * r;
    pos.set([x, y, z], i * 3); dir.set([x, y, z], i * 3); rnd[i] = Math.random();
    band[i] = Math.abs(y) < 0.06 ? 1 : 0;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aRnd", new THREE.BufferAttribute(rnd, 1));
  geo.setAttribute("aBand", new THREE.BufferAttribute(band, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uT: { value: 0 }, uScat: { value: 0 }, uPulse: { value: 0 }, uPR: { value: renderer.getPixelRatio() }, uMouse: { value: new THREE.Vector3(9, 9, 9) } },
    vertexShader: `uniform float uT, uScat, uPulse, uPR; uniform vec3 uMouse; attribute float aRnd, aBand; varying float vA; varying float vB; varying float vR;
      float n3(vec3 p){ return sin(p.x*3.1+uT*.7)*sin(p.y*2.7-uT*.5)*sin(p.z*3.3+uT*.6); }
      void main(){
        vec3 d = normalize(position);
        float w = n3(d*1.7)*.09 + sin(d.y*14.+uT*2.)*.012;
        float r = 1.42 + w + uPulse*.18*sin(uT*7.+aRnd*6.28);
        vec3 p = d*r;
        p += d*uScat*(0.6 + aRnd*2.4);
        p.y += uScat*(aRnd-.5)*1.2;
        vec4 mv = modelViewMatrix*vec4(p,1.);
        vec4 wp = modelMatrix*vec4(p,1.);
        float md = distance(wp.xyz, uMouse);
        mv.xyz += normalize(mv.xyz)*0.;
        mv.xy += normalize(wp.xy - uMouse.xy + 1e-4) * smoothstep(.9, 0., md) * .25;
        gl_Position = projectionMatrix*mv;
        float face = clamp(dot(normalize((modelMatrix*vec4(d,0.)).xyz), vec3(0,0,1))*.5+.6, .15, 1.);
        vA = face * (1. - uScat*.55);
        vB = aBand; vR = aRnd;
        gl_PointSize = (1.6 + aRnd*1.8 + aBand*1.8) * uPR * (6.2 / -mv.z);
      }`,
    fragmentShader: `varying float vA; varying float vB; varying float vR;
      void main(){ vec2 c = gl_PointCoord-.5; float d = length(c); if(d>.5) discard;
        float a = smoothstep(.5,.0,d) * vA;
        vec3 blue = vec3(.36,.74,.97), white = vec3(.9,.94,1.), red = vec3(.9,.16,.2);
        vec3 col = mix(blue, white, step(.82, vR));
        col = mix(col, red, vB);
        gl_FragColor = vec4(col*a*1.1, a); }`
  });
  const pts = new THREE.Points(geo, mat);
  const grp = new THREE.Group(); grp.add(pts); grp.rotation.z = 0.32; scene.add(grp);
  /* orbit ring */
  const ringG = new THREE.BufferGeometry(), RN = 380, rp = new Float32Array(RN * 3);
  for (let i = 0; i < RN; i++) { const a = i / RN * Math.PI * 2; rp.set([Math.cos(a) * 2.0, (Math.random() - .5) * .03, Math.sin(a) * 2.0], i * 3); }
  ringG.setAttribute("position", new THREE.BufferAttribute(rp, 3));
  const ring = new THREE.Points(ringG, new THREE.PointsMaterial({ size: 0.022, color: 0xd0262d, transparent: true, opacity: .9, blending: THREE.AdditiveBlending, depthWrite: false }));
  ring.rotation.x = 1.25; grp.add(ring);

  const st = { rx: 0.2, ry: 0, vx: 0, vy: 0.0025, drag: false, lx: 0, ly: 0, scat: 0, scatT: 0, pulse: 0, run: false, vis: true };
  const onDown = e => { st.drag = true; st.lx = e.clientX; st.ly = e.clientY; canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId); };
  const onMove = e => {
    const r = canvas.getBoundingClientRect();
    const mx = ((e.clientX - r.left) / r.width) * 2 - 1, my = -((e.clientY - r.top) / r.height) * 2 + 1;
    const v = new THREE.Vector3(mx, my, 0.5).unproject(camera).sub(camera.position).normalize();
    const t = -camera.position.z / v.z; mat.uniforms.uMouse.value.copy(camera.position).addScaledVector(v, t);
    if (!st.drag) return;
    st.vy = (e.clientX - st.lx) * 0.0009; st.vx = (e.clientY - st.ly) * 0.0009; st.lx = e.clientX; st.ly = e.clientY;
  };
  const onUp = () => { st.drag = false; };
  const onLeave = () => { mat.uniforms.uMouse.value.set(9, 9, 9); };
  canvas.addEventListener("pointerdown", onDown); canvas.addEventListener("pointermove", onMove);
  addEventListener("pointerup", onUp); canvas.addEventListener("pointerleave", onLeave);
  const clock = new THREE.Clock(); let raf = 0, w0 = 0, h0 = 0;
  function size() { const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h || (w === w0 && h === h0)) return; w0 = w; h0 = h; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  function frame() {
    raf = 0; if (!st.vis) return;
    const dt = Math.min(clock.getDelta(), 0.05); size();
    mat.uniforms.uT.value += dt;
    if (!st.drag) { st.vy = damp(st.vy, 0.0025, 1.2, dt); st.vx = damp(st.vx, 0, 1.5, dt); }
    st.ry += st.vy * dt * 60; st.rx = clamp(st.rx + st.vx * dt * 60, -0.9, 0.9);
    pts.rotation.y = st.ry; pts.rotation.x = st.rx; ring.rotation.z = st.ry * 0.6;
    st.scat = damp(st.scat, st.scatT, 3, dt); mat.uniforms.uScat.value = st.scat;
    st.pulse = damp(st.pulse, 0, 2, dt); mat.uniforms.uPulse.value = st.pulse;
    renderer.render(scene, camera);
    if (st.run) raf = requestAnimationFrame(frame);
  }
  return {
    start() { if (st.run) return; st.run = true; clock.getDelta(); raf = requestAnimationFrame(frame); },
    stop() { st.run = false; if (raf) cancelAnimationFrame(raf); raf = 0; },
    setVisible(v) { st.vis = v; if (v && st.run && !raf) { clock.getDelta(); raf = requestAnimationFrame(frame); } },
    setScroll(p) { st.scatT = clamp(p, 0, 1); st.vy += 0; },
    spin(d) { st.vy += d; },
    pulse() { st.pulse = 1; },
    renderOnce() { const r = st.run; st.run = false; st.vis = true; frame(); st.run = r; }
  };
}
window.CTZ3D = { mount, sphere };
