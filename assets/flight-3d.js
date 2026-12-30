/* Full Duplex flight view 3D scene (/launches/flight/).
   Rebuilds the landing-page hero look (assets/hero-3d.js) in the same Three.js: glossy round pedestal,
   dark-glass globe with neon orbital rings, and the same gentle camera sway: autoOrbit = sin(t * 0.22) * 0.24.
   Adds the planned rocket climb, the released satellite, and a phone, home, portable dish and ground station on the base.
   Everything sits in one stage group, so the rocket, satellite, signals and base objects stay lined up as the view turns.
   Loaded lazily by flight.js. Falls back to the still image if WebGL is unavailable.
   Pauses off screen, when the tab is hidden, and with the pause button. Still view when prefers-reduced-motion is set. */
import * as THREE from './vendor/three.module.min.js';

export function start(opts) {
  const art = opts.art;
  const reduced = !!opts.reduced;
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' }); }
  catch (e) { return null; }
  if (!renderer.getContext()) return null;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.28;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const canvas = renderer.domElement;
  canvas.className = 'fs-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  art.appendChild(canvas);

  const CYAN = 0x38bdf8, VIOLET = 0xa855f7, AMBER = 0xf59e0b, ICE = 0x93c5fd;
  function glowTex(inner, mid, size = 128) {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, inner); g.addColorStop(0.28, mid); g.addColorStop(0.65, 'rgba(0,0,0,0.08)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(0, 0, size, size);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  const texCyan = glowTex('rgba(224,247,255,1)', 'rgba(56,189,248,0.65)');
  const texViolet = glowTex('rgba(243,232,255,1)', 'rgba(168,85,247,0.65)');
  const texAmber = glowTex('rgba(254,243,199,1)', 'rgba(245,158,11,0.65)');
  function pedestalTex(size = 512) {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const x = c.getContext('2d'), cx = size / 2, cy = size / 2;
    const bg = x.createRadialGradient(cx, cy, size * 0.04, cx, cy, size * 0.5);
    bg.addColorStop(0, '#131d33'); bg.addColorStop(0.45, '#0b1120'); bg.addColorStop(0.82, '#070b15'); bg.addColorStop(1, '#04070f');
    x.fillStyle = bg; x.fillRect(0, 0, size, size);
    [0.18, 0.30, 0.41, 0.47].forEach((r, i) => { x.beginPath(); x.arc(cx, cy, size * r, 0, Math.PI * 2);
      x.strokeStyle = i === 3 ? 'rgba(56,189,248,0.34)' : 'rgba(148,163,184,0.12)'; x.lineWidth = i === 3 ? 2 : 1; x.stroke(); });
    for (let i = 0; i < 72; i++) { const a = i / 72 * Math.PI * 2, r1 = size * 0.455, r2 = size * (i % 6 ? 0.445 : 0.435);
      x.beginPath(); x.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); x.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
      x.strokeStyle = 'rgba(148,163,184,0.25)'; x.lineWidth = 1; x.stroke(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x040711, 0.042);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  const stage = new THREE.Group(); scene.add(stage);

  scene.add(new THREE.AmbientLight(0xbfd4ff, 1.3));
  const cyanLight = new THREE.PointLight(CYAN, 17, 18); cyanLight.position.set(-3, 2.5, 3); scene.add(cyanLight);
  const violetLight = new THREE.PointLight(VIOLET, 15, 18); violetLight.position.set(3.5, 1.5, 2); scene.add(violetLight);
  const key = new THREE.DirectionalLight(0xffffff, 1.1); key.position.set(2, 5, 4); scene.add(key);

  // stars
  { const n = 320, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const r = 14 + Math.random() * 18, phi = Math.acos(2 * Math.random() - 1), th = Math.random() * Math.PI * 2;
      pos[i * 3] = r * Math.sin(phi) * Math.cos(th); pos[i * 3 + 1] = r * Math.cos(phi); pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(th) - 6; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xbcd7ff, size: 0.07, transparent: true, opacity: 0.62, blending: THREE.AdditiveBlending, depthWrite: false }))); }

  // pedestal
  const TOP = -1.53; // top surface of the pedestal
  { const ped = new THREE.Group(); ped.position.set(0, -1.62, 0); stage.add(ped);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(2.65, 2.78, 0.18, 72), new THREE.MeshPhysicalMaterial({ color: 0x101829, map: pedestalTex(), metalness: 0.82, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.08 }));
    ped.add(top);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(2.96, 3.16, 0.24, 72), new THREE.MeshStandardMaterial({ color: 0x060a14, metalness: 0.85, roughness: 0.28 }));
    base.position.y = -0.2; ped.add(base);
    const rimC = new THREE.Mesh(new THREE.TorusGeometry(2.70, 0.022, 16, 96), new THREE.MeshBasicMaterial({ color: CYAN })); rimC.rotation.x = Math.PI / 2; rimC.position.y = 0.085; ped.add(rimC);
    const rimV = new THREE.Mesh(new THREE.TorusGeometry(2.98, 0.016, 12, 96), new THREE.MeshBasicMaterial({ color: VIOLET, transparent: true, opacity: 0.72 })); rimV.rotation.x = Math.PI / 2; rimV.position.y = -0.09; ped.add(rimV);
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4), new THREE.MeshBasicMaterial({ map: texCyan, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false }));
    pool.rotation.x = -Math.PI / 2; pool.position.y = 0.096; ped.add(pool);
    const vp = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4), new THREE.MeshBasicMaterial({ map: texViolet, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false }));
    vp.rotation.x = -Math.PI / 2; vp.position.set(-0.55, 0.097, -0.45); ped.add(vp); }

  // globe
  const core = new THREE.Group(); core.position.set(0, 0.28, 0); stage.add(core);
  const planet = new THREE.Mesh(new THREE.SphereGeometry(1.08, 48, 48), new THREE.MeshPhysicalMaterial({ color: 0x09142b, emissive: 0x061229, emissiveIntensity: 0.8, metalness: 0.35, roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.1 }));
  core.add(planet);
  // Same globe build as the landing page (assets/hero-3d.js): Fresnel rim, soft halo, faint wire cage, 220 coloured nodes
  const atmos = new THREE.Mesh(new THREE.SphereGeometry(1.08 * 1.045, 48, 48), new THREE.ShaderMaterial({
    uniforms: { uColorA: { value: new THREE.Color(CYAN) }, uColorB: { value: new THREE.Color(VIOLET) } },
    vertexShader: 'varying vec3 vNormal; varying vec3 vViewPos; varying vec3 vWorldPos; void main(){ vNormal = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vViewPos = -mv.xyz; vWorldPos = position; gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform vec3 uColorA; uniform vec3 uColorB; varying vec3 vNormal; varying vec3 vViewPos; varying vec3 vWorldPos; void main(){ vec3 n = normalize(vNormal); vec3 v = normalize(vViewPos); float fresnel = pow(1.0 - max(dot(n, v), 0.0), 2.8); float mixFactor = smoothstep(-0.8, 0.9, vWorldPos.x * 0.55 + vWorldPos.y * 0.45); vec3 col = mix(uColorB, uColorA, mixFactor); gl_FragColor = vec4(col * 1.45, fresnel * 0.92); }',
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.FrontSide }));
  core.add(atmos);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: texCyan, color: 0x67e8f9, transparent: true, opacity: 0.36, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.scale.set(4.1, 4.1, 1); core.add(halo);
  core.add(new THREE.Mesh(new THREE.SphereGeometry(1.08 * 1.012, 24, 16), new THREE.MeshBasicMaterial({ color: CYAN, wireframe: true, transparent: true, opacity: 0.11 })));
  const dots = (() => { const n = 220, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), ga = Math.PI * (3 - Math.sqrt(5));
    const cC = new THREE.Color(CYAN), cV = new THREE.Color(VIOLET), cA = new THREE.Color(AMBER);
    for (let i = 0; i < n; i++) { const y = 1 - (i / (n - 1)) * 2, r = Math.sqrt(Math.max(0, 1 - y * y)), th = ga * i, rr = 1.08 * 1.02;
      pos[i * 3] = Math.cos(th) * r * rr; pos[i * 3 + 1] = y * rr; pos[i * 3 + 2] = Math.sin(th) * r * rr;
      const c = i % 11 === 0 ? cA : i % 3 === 0 ? cV : cC; col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return new THREE.Points(g, new THREE.PointsMaterial({ size: 0.048, vertexColors: true, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })); })();
  core.add(dots);

  // orbital rings
  const rings = [];
  [{ radius: 1.72, tiltX: 0.48, tiltZ: -0.32, color: CYAN, speed: 0.52, phase: 0.4 },
   { radius: 2.04, tiltX: -0.58, tiltZ: 0.42, color: VIOLET, speed: -0.39, phase: 2.1 },
   { radius: 2.34, tiltX: 0.24, tiltZ: 0.64, color: AMBER, speed: 0.31, phase: 4.3 },
   { radius: 1.54, tiltX: -0.22, tiltZ: -0.68, color: ICE, speed: 0.64, phase: 3.1 }].forEach((cfg) => {
    const pivot = new THREE.Group(); pivot.rotation.set(cfg.tiltX, 0, cfg.tiltZ); core.add(pivot);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(cfg.radius, 0.008, 8, 128), new THREE.MeshBasicMaterial({ color: cfg.color, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending }));
    ring.rotation.x = Math.PI / 2; pivot.add(ring);
    const sat = new THREE.Group();
    sat.add(new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.07, 0.09), new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.88, roughness: 0.2 })));
    const pm = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, metalness: 0.6, roughness: 0.3, emissive: 0x1e3a8a, emissiveIntensity: 0.5 });
    [-1, 1].forEach((s) => { const p = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.006, 0.08), pm); p.position.x = s * 0.15; sat.add(p); });
    pivot.add(sat);
    rings.push({ cfg, pivot, sat });
  });

  // ---- base objects ----
  const dark = () => new THREE.MeshPhysicalMaterial({ color: 0x1e2d4d, metalness: 0.6, roughness: 0.3, clearcoat: 1, emissive: 0x0b1a33, emissiveIntensity: 0.6 });
  const edgeMat = (c, o = 0.8) => new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: o });
  function edged(mesh, color, parent) { const e = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), edgeMat(color)); e.position.copy(mesh.position); e.rotation.copy(mesh.rotation); e.scale.copy(mesh.scale); parent.add(e); return e; }
  const targets = {};
  const anchors = {};
  function place(g, x, z) { g.position.set(x, TOP, z); stage.add(g); }

  // phone (as on the landing page)
  { const g = new THREE.Group(); place(g, 1.55, 1.25);
    const tilt = new THREE.Group(); tilt.rotation.set(-0.22, -0.5, -0.06); tilt.position.y = 0.42; g.add(tilt);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.78, 0.05), dark()); tilt.add(body); edged(body, CYAN, tilt);
    const c = document.createElement('canvas'); c.width = 128; c.height = 256; const x = c.getContext('2d');
    const sg = x.createLinearGradient(0, 0, 128, 256); sg.addColorStop(0, '#0c2340'); sg.addColorStop(0.55, '#071426'); sg.addColorStop(1, '#1a1038'); x.fillStyle = sg; x.fillRect(0, 0, 128, 256);
    x.strokeStyle = '#38bdf8'; x.lineWidth = 4; for (let i = 1; i <= 3; i++) { x.beginPath(); x.arc(64, 132, i * 16, Math.PI * 1.18, Math.PI * 1.82); x.stroke(); }
    x.fillStyle = '#6ee79a'; x.beginPath(); x.arc(64, 136, 6, 0, Math.PI * 2); x.fill();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.37, 0.72), new THREE.MeshBasicMaterial({ map: t })); scr.position.z = 0.028; tilt.add(scr);
    targets.phone = new THREE.Vector3(1.55, TOP + 0.5, 1.25); anchors.phone = new THREE.Vector3(1.55, TOP - 0.02, 1.25); }

  // house with a small roof dish
  { const g = new THREE.Group(); place(g, 0.62, 1.95);
    const walls = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.42, 0.5), dark()); walls.position.y = 0.21; g.add(walls); edged(walls, ICE, g);
    const roofGeo = new THREE.CylinderGeometry(0, 0.5, 0.32, 4, 1); const roof = new THREE.Mesh(roofGeo, new THREE.MeshPhysicalMaterial({ color: 0x3b2a63, metalness: 0.5, roughness: 0.25, clearcoat: 1 }));
    roof.rotation.y = Math.PI / 4; roof.scale.z = 0.82; roof.position.y = 0.58; g.add(roof); edged(roof, VIOLET, g);
    const win = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.16), new THREE.MeshBasicMaterial({ color: 0xfcd58a })); win.position.set(-0.15, 0.22, 0.252); g.add(win);
    const door = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.24), new THREE.MeshBasicMaterial({ color: 0x38bdf8 })); door.position.set(0.13, 0.12, 0.252); g.add(door);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 8), new THREE.MeshStandardMaterial({ color: 0x94a3b8 })); mast.position.set(0.2, 0.66, 0.05); g.add(mast);
    const dish = new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2.6), new THREE.MeshStandardMaterial({ color: 0xdbeafe, metalness: 0.4, roughness: 0.35, side: THREE.DoubleSide, emissive: 0x1d4ed8, emissiveIntensity: 0.25 }));
    dish.position.set(0.2, 0.74, 0.05); dish.rotation.set(-0.9, 0.3, 0); g.add(dish);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.006, 6, 32), new THREE.MeshBasicMaterial({ color: CYAN })); rim.position.copy(dish.position); rim.rotation.set(Math.PI / 2 - 0.9, 0.3, 0); g.add(rim);
    targets.home = new THREE.Vector3(0.82, TOP + 0.74, 2.0); anchors.home = new THREE.Vector3(0.62, TOP - 0.02, 1.95); }

  // portable dish: plain bright blue rounded face, slim dark navy edge and kickstand (as the broadband bot's dish), no lines, no logo
  { const g = new THREE.Group(); place(g, -0.55, 2.05);
    const rr = (w, h, r) => { const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
      s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s; };
    const tilt = new THREE.Group(); tilt.position.y = 0.27; tilt.rotation.set(-0.32, 0.18, 0.04); g.add(tilt);
    const edge = new THREE.Mesh(new THREE.ExtrudeGeometry(rr(0.5, 0.42, 0.06), { depth: 0.03, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2 }),
      new THREE.MeshPhysicalMaterial({ color: 0x0f1d3d, metalness: 0.4, roughness: 0.35, clearcoat: 0.6 }));
    edge.position.z = -0.015; tilt.add(edge);
    const face = new THREE.Mesh(new THREE.ShapeGeometry(rr(0.44, 0.36, 0.045), 8), new THREE.MeshBasicMaterial({ color: 0x2fb4e6 }));
    face.position.z = 0.0225; tilt.add(face);
    const kick = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.26, 0.018), new THREE.MeshStandardMaterial({ color: 0x14264a, metalness: 0.4, roughness: 0.4 }));
    kick.position.set(0, 0.12, -0.13); kick.rotation.x = 0.42; g.add(kick);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.02, 0.16), new THREE.MeshStandardMaterial({ color: 0x14264a })); foot.position.set(0, 0.01, 0.0); g.add(foot);
    targets.portable = new THREE.Vector3(-0.55, TOP + 0.3, 2.05); anchors.portable = new THREE.Vector3(-0.55, TOP - 0.02, 2.05); }

  // ground station: larger dish on a pedestal mount
  { const g = new THREE.Group(); place(g, -1.75, 1.45);
    const mount = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 0.34, 16), new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.3 })); mount.position.y = 0.17; g.add(mount);
    const dish = new THREE.Mesh(new THREE.SphereGeometry(0.36, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2.5), new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.35, roughness: 0.35, side: THREE.DoubleSide, emissive: 0x312e81, emissiveIntensity: 0.3 }));
    dish.position.y = 0.5; dish.rotation.set(-0.95, 0.55, 0); g.add(dish);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.345, 0.009, 6, 48), new THREE.MeshBasicMaterial({ color: VIOLET })); rim.position.copy(dish.position); rim.rotation.set(Math.PI / 2 - 0.95, 0, 0.55); g.add(rim);
    const feed = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.3, 6), new THREE.MeshStandardMaterial({ color: 0xcbd5e1 })); feed.position.set(0.1, 0.62, 0.12); feed.rotation.x = 0.6; g.add(feed);
    targets.ground = new THREE.Vector3(-1.75, TOP + 0.55, 1.45); anchors.ground = new THREE.Vector3(-1.75, TOP - 0.02, 1.45); }

  // ---- rocket ----
  const rocket = new THREE.Group(); stage.add(rocket);
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, metalness: 0.35, roughness: 0.35 });
  const f9 = new THREE.Group(); rocket.add(f9);
  { const body = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.62, 16), bodyMat); f9.add(body);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.2, 16), bodyMat); nose.position.y = 0.41; f9.add(nose);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.077, 0.077, 0.04, 16), new THREE.MeshBasicMaterial({ color: 0x1e293b })); band.position.y = 0.2; f9.add(band);
    for (let i = 0; i < 4; i++) { const fin = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.14, 0.09), new THREE.MeshStandardMaterial({ color: 0x334155 }));
      const a = i * Math.PI / 2; fin.position.set(Math.cos(a) * 0.1, -0.25, Math.sin(a) * 0.1); fin.rotation.y = -a; f9.add(fin); } }
  const ss = new THREE.Group(); rocket.add(ss);
  { const body = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.8, 16), new THREE.MeshStandardMaterial({ color: 0xd6dee8, metalness: 0.8, roughness: 0.25 })); ss.add(body);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.26, 16), bodyMat); nose.position.y = 0.53; ss.add(nose);
    for (let i = 0; i < 4; i++) { const fin = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.16, 0.1), new THREE.MeshStandardMaterial({ color: 0x475569 }));
      const a = i * Math.PI / 2 + Math.PI / 4; fin.position.set(Math.cos(a) * 0.11, i < 2 ? 0.36 : -0.32, Math.sin(a) * 0.11); fin.rotation.y = -a; ss.add(fin); } }
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.34, 12), new THREE.MeshBasicMaterial({ color: 0xffc46b, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending }));
  flame.rotation.x = Math.PI; flame.position.y = -0.48; rocket.add(flame);
  const flameGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: texAmber, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
  flameGlow.scale.set(0.5, 0.5, 1); flameGlow.position.y = -0.42; rocket.add(flameGlow);
  rocket.scale.setScalar(2.1);

  // pad glow
  const PAD = new THREE.Vector3(-2.1, TOP, -1.25);
  // small launch pad under the rocket: round concrete slab with a lit rim
  { const slab = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.5, 0.06, 40), new THREE.MeshStandardMaterial({ color: 0x2a3550, metalness: 0.5, roughness: 0.5 }));
    slab.position.copy(PAD).add(new THREE.Vector3(0, 0.03, 0)); stage.add(slab);
    const pr = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.012, 8, 48), new THREE.MeshBasicMaterial({ color: AMBER, transparent: true, opacity: 0.85 }));
    pr.rotation.x = Math.PI / 2; pr.position.copy(PAD).add(new THREE.Vector3(0, 0.065, 0)); stage.add(pr);
    const mount = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.05, 24), new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.7, roughness: 0.3 }));
    mount.position.copy(PAD).add(new THREE.Vector3(0, 0.085, 0)); stage.add(mount); }
  const padGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: texAmber, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  padGlow.scale.set(1.1, 1.1, 1); padGlow.position.copy(PAD).add(new THREE.Vector3(0, 0.05, 0)); stage.add(padGlow);

  // booster
  const boost = new THREE.Group(); stage.add(boost);
  boost.add(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.42, 12), bodyMat));
  boost.visible = false;

  // released satellite: bigger, picture-card style, a body with two solar wings (no middle panel)
  const relSat = new THREE.Group(); stage.add(relSat);
  relSat.add(new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.17, 0.18), new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.7, roughness: 0.25 })));
  const wingMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, emissive: 0x2563eb, emissiveIntensity: 0.8, metalness: 0.5, roughness: 0.3 });
  [-1, 1].forEach((s) => { const p = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.012, 0.2), wingMat); p.position.x = s * 0.37; relSat.add(p);
    const fr = new THREE.LineSegments(new THREE.EdgesGeometry(p.geometry), new THREE.LineBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.8 })); fr.position.copy(p.position); relSat.add(fr); });
  const satHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: texCyan, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
  satHalo.scale.set(1.3, 1.3, 1); relSat.add(satHalo);
  relSat.scale.setScalar(1.35);
  const SAT = new THREE.Vector3(1.55, 1.75, 0.35);
  relSat.position.copy(SAT); relSat.rotation.z = -0.2; relSat.visible = false;

  // rocket path: pad -> up the left -> arc over the globe -> satellite spot
  // climb path: straight up off the pad, then a smooth arc over the globe into orbit beside the satellite
  const path = new THREE.CatmullRomCurve3([
    new THREE.Vector3(PAD.x, TOP + 0.56, PAD.z),
    new THREE.Vector3(PAD.x, TOP + 1.3, PAD.z),
    new THREE.Vector3(PAD.x + 0.05, 0.75, PAD.z + 0.05),
    new THREE.Vector3(-1.75, 1.75, -0.6),
    new THREE.Vector3(-0.75, 2.3, -0.1),
    new THREE.Vector3(0.45, 2.35, 0.25),
    new THREE.Vector3(SAT.x - 0.15, SAT.y + 0.12, SAT.z),
  ], false, 'centripetal');

  const trailN = 120;
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((trailN + 1) * 3), 3));
  const trail = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color: 0x8fdbff, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending }));
  stage.add(trail);

  // signal beams
  const beams = {};
  const beamColor = { phone: CYAN, home: AMBER, portable: AMBER, ground: VIOLET };
  ['phone', 'home', 'portable', 'ground'].forEach((k) => {
    const segs = 40, geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((segs + 1) * 3), 3));
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: beamColor[k], transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending }));
    const glow = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: beamColor[k], transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending }));
    const pulse = new THREE.Sprite(new THREE.SpriteMaterial({ map: k === 'ground' ? texViolet : k === 'phone' ? texCyan : texAmber, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
    pulse.scale.set(0.3, 0.3, 1);
    stage.add(line); stage.add(pulse);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.24, 40), new THREE.MeshBasicMaterial({ color: beamColor[k], transparent: true, opacity: 0.6, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.copy(anchors[k]).add(new THREE.Vector3(0, 0.01, 0)); stage.add(ring);
    const tubeCore = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
    const tubeGlow = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: beamColor[k], transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
    stage.add(tubeCore); stage.add(tubeGlow); tubeCore.visible = tubeGlow.visible = false;
    beams[k] = { tubeCore, tubeGlow, segs, geo, line, pulse, ring, curve: new THREE.QuadraticBezierCurve3(SAT.clone(), SAT.clone(), targets[k].clone()), on: false };
    line.visible = pulse.visible = ring.visible = false;
  });

  // labels (HTML, projected)
  const labelLayer = document.createElement('div'); labelLayer.className = 'fs-labels'; labelLayer.setAttribute('aria-hidden', 'true'); art.appendChild(labelLayer);
  const labelEls = {};
  [['phone', 'Phone'], ['home', 'Home'], ['portable', 'Portable dish'], ['ground', 'Ground station']].forEach(([k, txt]) => {
    const el = document.createElement('span'); el.className = 'fs-label fs-label-' + k; el.textContent = txt; labelLayer.appendChild(el); labelEls[k] = el; });
  const labelRow = document.createElement('div'); labelRow.className = 'fs-labelrow'; labelRow.setAttribute('aria-hidden', 'true');
  ['ground', 'portable', 'home', 'phone'].forEach((k) => { const s = document.createElement('span'); s.className = 'fs-label fs-label-' + k; s.textContent = labelEls[k].textContent; labelRow.appendChild(s); });
  art.parentNode.insertBefore(labelRow, art.nextSibling);

  // state
  let flight = { u: 0, t: -1, released: false, sep: false, boostB: 0, showBoost: false, starship: false, links: {} };
  let elapsed = 1.6, lastTime = performance.now(), running = false, userPaused = false, visible = true, raf = 0;
  let W = 1, H = 1, portrait = false;
  const camTarget = new THREE.Vector3();

  function resize() {
    const r = art.getBoundingClientRect();
    W = Math.max(1, Math.round(r.width)); H = Math.max(1, Math.round(r.height));
    renderer.setSize(W, H, false);
    camera.aspect = W / H; camera.updateProjectionMatrix();
    portrait = W < 560;
    if (portrait) { stage.position.set(0, 0.95, 0); stage.scale.setScalar(1.0); camTarget.set(0, 0.75, 0); }
    else { stage.position.set(0.7, 0.12, 0); stage.scale.setScalar(0.98); camTarget.set(0.15, 0.05, 0); }
    renderOnce();
  }

  function updateTrail(u) {
    const arr = trailGeo.attributes.position.array;
    for (let i = 0; i <= trailN; i++) { const p = path.getPoint(u * i / trailN); arr[i * 3] = p.x; arr[i * 3 + 1] = p.y; arr[i * 3 + 2] = p.z; }
    trailGeo.attributes.position.needsUpdate = true;
    trailGeo.setDrawRange(0, trailN + 1);
  }

  const up = new THREE.Vector3(0, 1, 0), tan = new THREE.Vector3(), q = new THREE.Quaternion();
  function updateScene(t) {
    planet.rotation.y = t * 0.14; dots.rotation.y = t * 0.14;
    core.position.y = 0.28 + Math.sin(t * 0.9) * 0.055;
    rings.forEach((s) => { const a = t * s.cfg.speed + s.cfg.phase; s.sat.position.set(Math.cos(a) * s.cfg.radius, 0, Math.sin(a) * s.cfg.radius); s.sat.lookAt(0, 0, 0); });
    const autoOrbit = reduced ? 0.12 : Math.sin(t * 0.22) * 0.24;
    const dist = portrait ? 9.6 : 9.4;
    camera.position.set(Math.sin(autoOrbit) * dist, portrait ? 2.3 : 1.9, Math.cos(autoOrbit) * dist);
    camera.lookAt(camTarget);

    // rocket
    const u = Math.max(0, Math.min(1, flight.u));
    const p = path.getPoint(u); rocket.position.copy(p); if (flight.t <= 0) rocket.position.y += 0.11;
    if (flight.t <= 0) rocket.quaternion.identity(); else { path.getTangent(u, tan); q.setFromUnitVectors(up, tan.normalize()); rocket.quaternion.copy(q); }
    rocket.visible = !flight.released;
    const burning = flight.t > 0 && !flight.released;
    flame.visible = flameGlow.visible = burning;
    f9.visible = !flight.starship; ss.visible = flight.starship;
    padGlow.material.opacity = flight.t > 0 && flight.t < 25 ? Math.max(0, 1 - flight.t / 25) * 0.9 : (flight.t <= 0 ? 0.25 : 0);
    trail.visible = flight.t > 0 && u > 0.01;
    if (flight.released) trail.visible = false; else if (trail.visible) updateTrail(u);
    boost.visible = flight.showBoost;
    relSat.visible = flight.released;
    Object.keys(beams).forEach((k, i) => {
      const b = beams[k], on = flight.released && !!flight.links[k];
      b.pulse.visible = b.ring.visible = on; b.line.visible = false;
      const primary = flight.links.phone ? k === 'phone' : (k === 'home' || k === 'portable');
      b.tubeCore.visible = b.tubeGlow.visible = on;
      if (!on) return;
      const mid = SAT.clone().lerp(targets[k], 0.5); if (k === 'ground') { mid.x -= 0.5; mid.z += 0.6; } // service beams stay straight: radio travels in a straight line
      b.curve.v0.copy(SAT); b.curve.v1.copy(mid); b.curve.v2.copy(targets[k]);
      const arr = b.geo.attributes.position.array;
      for (let j = 0; j <= b.segs; j++) { const v = b.curve.getPoint(j / b.segs); arr[j * 3] = v.x; arr[j * 3 + 1] = v.y; arr[j * 3 + 2] = v.z; }
      b.geo.attributes.position.needsUpdate = true;
      b.tubeCore.geometry.dispose(); b.tubeGlow.geometry.dispose();
      b.tubeCore.geometry = new THREE.TubeGeometry(b.curve, 32, primary ? 0.022 : 0.008, 8, false);
      b.tubeGlow.geometry = new THREE.TubeGeometry(b.curve, 32, primary ? 0.07 : 0.022, 8, false);
      b.tubeCore.material.color.set(primary ? 0xffffff : beamColor[k]);
      b.tubeGlow.material.opacity = primary ? 0.55 : 0.22;
      const pu = reduced ? 0.5 : (t * 0.45 + i * 0.27) % 1;
      b.pulse.position.copy(b.curve.getPoint(pu));
      const rs = 1 + (reduced ? 0.3 : ((t * 0.6 + i * 0.3) % 1)) * 1.2; b.ring.scale.set(rs, rs, 1);
    });
    stage.updateMatrixWorld(true);
    placeLabels();
  }

  const v = new THREE.Vector3();
  const lp = {};
  function placeLabels() {
    const keys = ['ground', 'portable', 'home', 'phone'];
    const narrow = W < 560;
    labelLayer.classList.toggle('fs-labels-row', narrow);
    art.parentNode.classList.toggle('fs-narrow', narrow);
    if (narrow) { keys.forEach((k) => { labelEls[k].style.transform = ''; }); return; }
    const items = keys.map((k) => {
      v.copy(anchors[k]); stage.localToWorld(v); v.project(camera);
      const el = labelEls[k];
      return { k, el, x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H + 34, w: el.offsetWidth || 60, h: el.offsetHeight || 18 };
    }).sort((a, b) => a.x - b.x);
    // separate horizontally where possible, otherwise drop to a second line
    for (let i = 1; i < items.length; i++) {
      const a = items[i - 1], b = items[i];
      const need = (a.w + b.w) / 2 + 6;
      if (b.x - a.x < need && Math.abs(b.y - a.y) < (a.h + b.h) / 2 + 3) {
        const push = need - (b.x - a.x);
        if (b.x + push + b.w / 2 <= W - 4 && a.x - push * 0.3 - a.w / 2 >= 4) { b.x += push; }
        else b.y = a.y + (a.h + b.h) / 2 + 4;
      }
    }
    // keep a clear gap between neighbouring labels after edge clamping
    for (let pass = 0; pass < 3; pass++) for (let i = 1; i < items.length; i++) {
      const a = items[i - 1], b = items[i];
      const need = (a.w + b.w) / 2 + 8;
      if (b.x - a.x < need && Math.abs(b.y - a.y) < (a.h + b.h) / 2 + 2) {
        const push = need - (b.x - a.x);
        if (b.x + push + b.w / 2 <= W - 4) b.x += push;
        else if (a.x - push - a.w / 2 >= 4) a.x -= push;
        else b.y = a.y + (a.h + b.h) / 2 + 4;
      }
    }
    items.forEach((it) => {
      it.x = Math.max(it.w / 2 + 4, Math.min(W - it.w / 2 - 4, it.x));
      it.y = Math.min(H - it.h / 2 - 2, it.y);
      it.el.style.transform = 'translate(' + it.x.toFixed(1) + 'px,' + it.y.toFixed(1) + 'px) translate(-50%,-50%)';
    });
  }

  function renderOnce() { updateScene(elapsed); renderer.render(scene, camera); }
  function frame(now) {
    raf = 0;
    if (!running) return;
    const dt = Math.min(0.05, (now - lastTime) / 1000); lastTime = now;
    if (!reduced) elapsed += dt;
    updateScene(elapsed); renderer.render(scene, camera);
    if (!reduced) raf = requestAnimationFrame(frame);
  }
  function sync() {
    const should = !reduced && !userPaused && visible && !document.hidden;
    if (should && !running) { running = true; lastTime = performance.now(); raf = requestAnimationFrame(frame); }
    else if (!should && running) { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; }
  }
  document.addEventListener('visibilitychange', sync);
  if ('IntersectionObserver' in window) new IntersectionObserver((en) => { visible = en.some((e) => e.isIntersecting); sync(); }, { threshold: 0.02 }).observe(art);
  if ('ResizeObserver' in window) new ResizeObserver(resize).observe(art); else window.addEventListener('resize', resize);
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); running = false; art.classList.remove('fs-3d-on'); });

  resize();
  art.classList.add('fs-3d-on');
  sync();
  return {
    setFlight(f) { flight = Object.assign(flight, f); if (!running) renderOnce(); },
    setPaused(p) { userPaused = !!p; sync(); if (!running) renderOnce(); },
    angle() { return reduced ? 0.12 : Math.sin(elapsed * 0.22) * 0.24; },
    isRunning() { return running; },
  };
}
