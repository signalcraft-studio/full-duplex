/* Full Duplex 3D Orbital Hero Prototype (Three.js ESM)
   Deep obsidian reflective stage, dark-glass planetary core with Fresnel rim glow,
   tilted neon orbital rings (cyan / violet / amber), orbiting satellite nodes with
   trailing light arcs, stylized smartphone receiver on the pedestal, animated
   signal-beam pulses, smooth camera orbit + pointer parallax + drag-to-orbit.
   Respects prefers-reduced-motion, caps DPR at 2, pauses offscreen, and degrades
   cleanly to the CSS dark-glow stage if WebGL is unavailable. */
import * as THREE from './vendor/three.module.min.js';

(function initHero3D() {
  const root = document.getElementById('hero-3d');
  if (!root) return;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // --- 1. Smooth HUD count-up animations (real Full Duplex stats from data-count) ---
  const counters = Array.from(root.querySelectorAll('[data-count]'));
  function runCounters() {
    counters.forEach((el) => {
      const target = Number(el.getAttribute('data-count'));
      if (!Number.isFinite(target)) return;
      const prefix = el.getAttribute('data-prefix') || '';
      const pad = Number(el.getAttribute('data-pad') || 0);
      const format = (v) => {
        const n = Math.round(v);
        if (pad > 0) return prefix + String(n).padStart(pad, '0');
        return prefix + n.toLocaleString('en-GB');
      };
      if (reducedMotion) {
        el.textContent = format(target);
        return;
      }
      const dur = 1100;
      const start = performance.now();
      const tick = (now) => {
        const t = Math.min(1, (now - start) / dur);
        const eased = 1 - Math.pow(1 - t, 3);
        el.textContent = format(target * eased);
        if (t < 1) requestAnimationFrame(tick);
        else el.textContent = format(target);
      };
      requestAnimationFrame(tick);
    });
  }
  runCounters();

  // --- 2. WebGL / Three.js setup ---
  const mount = root.querySelector('.h3d-canvas-wrap');
  if (!mount) return;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
  } catch (err) {
    root.classList.add('h3d-fallback');
    return;
  }

  const gl = renderer.getContext();
  if (!gl) {
    root.classList.add('h3d-fallback');
    return;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.28;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.className = 'h3d-canvas';
  renderer.domElement.setAttribute('aria-hidden', 'true');
  mount.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x040711, 0.042);

  const camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 100);

  // Palette matching the dark obsidian + neon cyan / violet / amber aesthetic
  const COL_CYAN = 0x38bdf8;
  const COL_VIOLET = 0xa855f7;
  const COL_AMBER = 0xf59e0b;
  const COL_ICE = 0x93c5fd;

  // --- Helper: soft radial glow sprite texture ---
  function makeGlowTexture(innerHex, midHex, size = 128) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0.0, innerHex);
    g.addColorStop(0.28, midHex);
    g.addColorStop(0.65, 'rgba(0,0,0,0.08)');
    g.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  const texCyanGlow = makeGlowTexture('rgba(224,247,255,1)', 'rgba(56,189,248,0.65)');
  const texVioletGlow = makeGlowTexture('rgba(243,232,255,1)', 'rgba(168,85,247,0.65)');
  const texAmberGlow = makeGlowTexture('rgba(254,243,199,1)', 'rgba(245,158,11,0.65)');

  // --- Helper: glossy radial pedestal surface texture (etched telemetry ticks + sheen) ---
  function makePedestalTexture(size = 512) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    const cx = size / 2;
    const cy = size / 2;

    const bg = ctx.createRadialGradient(cx, cy, size * 0.04, cx, cy, size * 0.5);
    bg.addColorStop(0, '#131d33');
    bg.addColorStop(0.45, '#0b1120');
    bg.addColorStop(0.82, '#070b15');
    bg.addColorStop(1, '#04070f');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);

    // Subtle concentric orbital rings etched into the stage top
    [0.18, 0.30, 0.41, 0.47].forEach((r, idx) => {
      ctx.beginPath();
      ctx.arc(cx, cy, size * r, 0, Math.PI * 2);
      ctx.strokeStyle = idx === 3 ? 'rgba(56,189,248,0.34)' : 'rgba(148,163,184,0.12)';
      ctx.lineWidth = idx === 3 ? 2 : 1;
      ctx.stroke();
    });

    // Azimuth degree ticks around outer perimeter
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      const major = i % 6 === 0;
      const r0 = size * (major ? 0.435 : 0.452);
      const r1 = size * 0.468;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.strokeStyle = major ? 'rgba(56,189,248,0.42)' : 'rgba(148,163,184,0.16)';
      ctx.lineWidth = major ? 1.8 : 1;
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  // --- Studio Lighting ---
  const ambient = new THREE.AmbientLight(0x1b2640, 1.35);
  scene.add(ambient);

  const keyLight = new THREE.DirectionalLight(0xdbeafe, 1.65);
  keyLight.position.set(5, 9, 6);
  scene.add(keyLight);

  const cyanLight = new THREE.PointLight(COL_CYAN, 18, 18, 1.6);
  cyanLight.position.set(-3.2, 2.4, 3.0);
  scene.add(cyanLight);

  const violetLight = new THREE.PointLight(COL_VIOLET, 16, 18, 1.6);
  violetLight.position.set(3.8, 3.2, -2.5);
  scene.add(violetLight);

  const amberLight = new THREE.PointLight(COL_AMBER, 10, 14, 1.6);
  amberLight.position.set(2.4, -0.4, 3.4);
  scene.add(amberLight);

  // Root focal stage group (shifted right on desktop so left copy breathes)
  const stageGroup = new THREE.Group();
  scene.add(stageGroup);

  // --- 3. Architectural vertical slatted backdrop (curved dark fins catching neon rim light) ---
  const slatsGroup = new THREE.Group();
  const slatGeo = new THREE.BoxGeometry(0.11, 7.6, 0.24);
  const slatMat = new THREE.MeshStandardMaterial({
    color: 0x090f1d,
    metalness: 0.72,
    roughness: 0.34,
  });
  const slatCount = 26;
  for (let i = 0; i < slatCount; i++) {
    const t = i / (slatCount - 1);
    const angle = (t - 0.5) * Math.PI * 0.92;
    const radius = 6.2;
    const slat = new THREE.Mesh(slatGeo, slatMat);
    slat.position.set(Math.sin(angle) * radius, 0.6, -Math.cos(angle) * radius + 0.8);
    slat.rotation.y = -angle;
    slatsGroup.add(slat);
  }
  stageGroup.add(slatsGroup);

  // --- 4. Glossy reflective circular orbital pedestal ---
  const pedestalGroup = new THREE.Group();
  pedestalGroup.position.set(0, -1.62, 0);
  stageGroup.add(pedestalGroup);

  const pedTex = makePedestalTexture(512);

  // Main upper glossy disc
  const topDiscGeo = new THREE.CylinderGeometry(2.65, 2.78, 0.18, 72);
  const topDiscMat = new THREE.MeshPhysicalMaterial({
    color: 0x101829,
    map: pedTex,
    metalness: 0.82,
    roughness: 0.16,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  const topDisc = new THREE.Mesh(topDiscGeo, topDiscMat);
  pedestalGroup.add(topDisc);

  // Lower stepped obsidian plinth
  const baseDiscGeo = new THREE.CylinderGeometry(2.96, 3.16, 0.24, 72);
  const baseDiscMat = new THREE.MeshStandardMaterial({
    color: 0x060a14,
    metalness: 0.85,
    roughness: 0.28,
  });
  const baseDisc = new THREE.Mesh(baseDiscGeo, baseDiscMat);
  baseDisc.position.y = -0.20;
  pedestalGroup.add(baseDisc);

  // Glowing metallic rim rings recessed around the pedestal
  const rimCyan = new THREE.Mesh(
    new THREE.TorusGeometry(2.70, 0.022, 16, 96),
    new THREE.MeshBasicMaterial({ color: COL_CYAN })
  );
  rimCyan.rotation.x = Math.PI / 2;
  rimCyan.position.y = 0.085;
  pedestalGroup.add(rimCyan);

  const rimViolet = new THREE.Mesh(
    new THREE.TorusGeometry(2.98, 0.016, 12, 96),
    new THREE.MeshBasicMaterial({ color: COL_VIOLET, transparent: true, opacity: 0.72 })
  );
  rimViolet.rotation.x = Math.PI / 2;
  rimViolet.position.y = -0.09;
  pedestalGroup.add(rimViolet);

  // Faux raytraced reflective light pools on the glossy pedestal top
  const poolPlaneGeo = new THREE.PlaneGeometry(4.4, 4.4);
  const corePool = new THREE.Mesh(
    poolPlaneGeo,
    new THREE.MeshBasicMaterial({
      map: texCyanGlow,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  corePool.rotation.x = -Math.PI / 2;
  corePool.position.y = 0.096;
  pedestalGroup.add(corePool);

  const violetPool = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, 3.4),
    new THREE.MeshBasicMaterial({
      map: texVioletGlow,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  violetPool.rotation.x = -Math.PI / 2;
  violetPool.position.set(-0.55, 0.097, -0.45);
  pedestalGroup.add(violetPool);

  // --- 5. Central dark-glass planetary core + Fresnel atmospheric rim ---
  const coreGroup = new THREE.Group();
  coreGroup.position.set(0, 0.28, 0);
  stageGroup.add(coreGroup);

  const coreRadius = 1.08;

  // Inner dark obsidian-indigo glass globe
  const planetMat = new THREE.MeshPhysicalMaterial({
    color: 0x09142b,
    emissive: 0x061229,
    emissiveIntensity: 0.8,
    metalness: 0.35,
    roughness: 0.14,
    clearcoat: 1.0,
    clearcoatRoughness: 0.1,
  });
  const planetMesh = new THREE.Mesh(new THREE.SphereGeometry(coreRadius, 48, 48), planetMat);
  coreGroup.add(planetMesh);

  // Custom GLSL Fresnel atmospheric rim glow (cyan + electric violet horizon)
  const atmosMat = new THREE.ShaderMaterial({
    uniforms: {
      uColorA: { value: new THREE.Color(COL_CYAN) },
      uColorB: { value: new THREE.Color(COL_VIOLET) },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewPos;
      varying vec3 vWorldPos;
      void main() {
        vNormal = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        vWorldPos = position;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      varying vec3 vWorldPos;
      void main() {
        vec3 n = normalize(vNormal);
        vec3 v = normalize(vViewPos);
        float fresnel = pow(1.0 - max(dot(n, v), 0.0), 2.8);
        float mixFactor = smoothstep(-0.8, 0.9, vWorldPos.x * 0.55 + vWorldPos.y * 0.45);
        vec3 col = mix(uColorB, uColorA, mixFactor);
        gl_FragColor = vec4(col * 1.45, fresnel * 0.92);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.FrontSide,
  });
  const atmosMesh = new THREE.Mesh(new THREE.SphereGeometry(coreRadius * 1.045, 48, 48), atmosMat);
  coreGroup.add(atmosMesh);

  // Outer soft halo shell behind the planet
  const haloSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texCyanGlow,
      color: 0x67e8f9,
      transparent: true,
      opacity: 0.36,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  haloSprite.scale.set(4.1, 4.1, 1);
  coreGroup.add(haloSprite);

  // Subtle glowing meridian / latitude wireframe cage around the core
  const wireMesh = new THREE.Mesh(
    new THREE.SphereGeometry(coreRadius * 1.012, 24, 16),
    new THREE.MeshBasicMaterial({
      color: COL_CYAN,
      wireframe: true,
      transparent: true,
      opacity: 0.11,
    })
  );
  coreGroup.add(wireMesh);

  // Glowing surface coverage nodes distributed on the globe (Fibonacci sphere)
  const dotCount = 220;
  const dotPositions = new Float32Array(dotCount * 3);
  const dotColors = new Float32Array(dotCount * 3);
  const cCyan = new THREE.Color(COL_CYAN);
  const cViolet = new THREE.Color(COL_VIOLET);
  const cAmber = new THREE.Color(COL_AMBER);
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < dotCount; i++) {
    const y = 1 - (i / (dotCount - 1)) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i;
    const rr = coreRadius * 1.02;
    dotPositions[i * 3] = Math.cos(theta) * r * rr;
    dotPositions[i * 3 + 1] = y * rr;
    dotPositions[i * 3 + 2] = Math.sin(theta) * r * rr;

    const pick = i % 11 === 0 ? cAmber : i % 3 === 0 ? cViolet : cCyan;
    dotColors[i * 3] = pick.r;
    dotColors[i * 3 + 1] = pick.g;
    dotColors[i * 3 + 2] = pick.b;
  }
  const dotGeo = new THREE.BufferGeometry();
  dotGeo.setAttribute('position', new THREE.BufferAttribute(dotPositions, 3));
  dotGeo.setAttribute('color', new THREE.BufferAttribute(dotColors, 3));
  const dotPoints = new THREE.Points(
    dotGeo,
    new THREE.PointsMaterial({
      size: 0.048,
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  coreGroup.add(dotPoints);

  // --- 6. Tilted neon orbital rings + orbiting satellite nodes + glowing light trails ---
  const orbitConfigs = [
    { radius: 1.72, tiltX: 0.48, tiltZ: -0.32, color: COL_CYAN, tex: texCyanGlow, speed: 0.52, phase: 0.4 },
    { radius: 2.04, tiltX: -0.58, tiltZ: 0.42, color: COL_VIOLET, tex: texVioletGlow, speed: -0.39, phase: 2.1 },
    { radius: 2.34, tiltX: 0.24, tiltZ: 0.64, color: COL_AMBER, tex: texAmberGlow, speed: 0.31, phase: 4.3 },
    { radius: 1.54, tiltX: -0.22, tiltZ: -0.68, color: COL_ICE, tex: texCyanGlow, speed: 0.64, phase: 3.1 },
  ];

  const satellites = [];

  function buildSatelliteMesh(accentColor, glowTex) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.07, 0.09),
      new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        metalness: 0.88,
        roughness: 0.2,
      })
    );
    g.add(body);

    const wingGeo = new THREE.BoxGeometry(0.26, 0.008, 0.075);
    const wingMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      emissive: accentColor,
      emissiveIntensity: 0.65,
      metalness: 0.7,
      roughness: 0.25,
    });
    const wingL = new THREE.Mesh(wingGeo, wingMat);
    wingL.position.x = -0.20;
    const wingR = new THREE.Mesh(wingGeo, wingMat);
    wingR.position.x = 0.20;
    g.add(wingL, wingR);

    const beacon = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTex,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    beacon.scale.set(0.58, 0.58, 1);
    g.add(beacon);

    return g;
  }

  orbitConfigs.forEach((cfg) => {
    const pivot = new THREE.Group();
    pivot.rotation.set(cfg.tiltX, 0, cfg.tiltZ);
    coreGroup.add(pivot);

    // Full delicate orbital ring
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(cfg.radius, 0.011, 12, 128),
      new THREE.MeshBasicMaterial({
        color: cfg.color,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
      })
    );
    ring.rotation.x = Math.PI / 2;
    pivot.add(ring);

    // Glowing light-trail arc that travels behind the satellite
    const trailArc = new THREE.Mesh(
      new THREE.TorusGeometry(cfg.radius, 0.026, 12, 48, Math.PI * 0.48),
      new THREE.MeshBasicMaterial({
        color: cfg.color,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
      })
    );
    trailArc.rotation.x = Math.PI / 2;
    pivot.add(trailArc);

    const sat = buildSatelliteMesh(cfg.color, cfg.tex);
    pivot.add(sat);

    satellites.push({ cfg, pivot, sat, trailArc, worldPos: new THREE.Vector3() });
  });

  // --- 7. Stylized glowing smartphone / receiver node on the pedestal ---
  const phoneGroup = new THREE.Group();
  phoneGroup.position.set(1.38, -1.16, 1.32);
  phoneGroup.rotation.set(-0.26, -0.58, -0.08);
  stageGroup.add(phoneGroup);

  // Metallic chassis
  const phoneBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.84, 0.055),
    new THREE.MeshPhysicalMaterial({
      color: 0x0f172a,
      metalness: 0.9,
      roughness: 0.18,
      clearcoat: 1.0,
    })
  );
  phoneGroup.add(phoneBody);

  // Glowing OLED screen face with signal bars drawn procedurally
  const screenCanvas = document.createElement('canvas');
  screenCanvas.width = 128;
  screenCanvas.height = 256;
  const sctx = screenCanvas.getContext('2d');
  const sg = sctx.createLinearGradient(0, 0, 128, 256);
  sg.addColorStop(0, '#0c2340');
  sg.addColorStop(0.55, '#071426');
  sg.addColorStop(1, '#1a1038');
  sctx.fillStyle = sg;
  sctx.fillRect(0, 0, 128, 256);
  // Subtle signal wave arcs on phone screen
  sctx.strokeStyle = '#38bdf8';
  sctx.lineWidth = 4;
  for (let i = 1; i <= 3; i++) {
    sctx.beginPath();
    sctx.arc(64, 132, i * 16, Math.PI * 1.18, Math.PI * 1.82);
    sctx.stroke();
  }
  sctx.fillStyle = '#6ee79a';
  sctx.beginPath();
  sctx.arc(64, 136, 6, 0, Math.PI * 2);
  sctx.fill();
  // Status bar pill
  sctx.fillStyle = 'rgba(56,189,248,0.85)';
  sctx.fillRect(28, 34, 72, 8);
  sctx.fillStyle = 'rgba(168,85,247,0.55)';
  sctx.fillRect(24, 178, 80, 10);
  sctx.fillStyle = 'rgba(255,255,255,0.28)';
  sctx.fillRect(36, 198, 56, 6);

  const screenTex = new THREE.CanvasTexture(screenCanvas);
  screenTex.colorSpace = THREE.SRGBColorSpace;
  const phoneScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.40, 0.77),
    new THREE.MeshBasicMaterial({ map: screenTex })
  );
  phoneScreen.position.z = 0.03;
  phoneGroup.add(phoneScreen);

  // Glowing cyan frame around phone
  const phoneEdge = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(0.47, 0.85, 0.06)),
    new THREE.LineBasicMaterial({ color: COL_CYAN, transparent: true, opacity: 0.75 })
  );
  phoneGroup.add(phoneEdge);

  // Pedestal signal ripple rings beneath the phone
  const rippleRings = [];
  for (let i = 0; i < 3; i++) {
    const rMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.24, 0.27, 48),
      new THREE.MeshBasicMaterial({
        color: i === 1 ? COL_VIOLET : COL_CYAN,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    rMesh.rotation.x = -Math.PI / 2;
    rMesh.position.set(1.38, -1.515, 1.32);
    stageGroup.add(rMesh);
    rippleRings.push({ mesh: rMesh, offset: i / 3 });
  }

  // Glowing light pool under the phone on the pedestal
  const phonePool = new THREE.Mesh(
    new THREE.PlaneGeometry(1.5, 1.5),
    new THREE.MeshBasicMaterial({
      map: texCyanGlow,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  phonePool.rotation.x = -Math.PI / 2;
  phonePool.position.set(1.38, -1.52, 1.32);
  stageGroup.add(phonePool);

  // --- 8. Animated neon signal-beam arcs pulsing from orbiting satellites to the phone ---
  const beamColors = [COL_CYAN, COL_VIOLET, COL_AMBER];
  const beamGlows = [texCyanGlow, texVioletGlow, texAmberGlow];
  const beams = beamColors.map((col, idx) => {
    const segs = 36;
    const posArr = new Float32Array((segs + 1) * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    const line = new THREE.Line(
      geo,
      new THREE.LineBasicMaterial({
        color: col,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
      })
    );
    stageGroup.add(line);

    const pulse = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: beamGlows[idx],
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    pulse.scale.set(0.36, 0.36, 1);
    stageGroup.add(pulse);

    return {
      satIndex: idx,
      segs,
      geo,
      posArr,
      line,
      pulse,
      curve: new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(),
        new THREE.Vector3(),
        new THREE.Vector3()
      ),
    };
  });

  // --- 9. Subtle star / signal dust particle field ---
  const starCount = 320;
  const starPos = new Float32Array(starCount * 3);
  const starCol = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const r = 4.2 + Math.random() * 9.5;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi) * 0.72 + 0.4;
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta) - 1.5;

    const c = i % 7 === 0 ? cAmber : i % 3 === 0 ? cViolet : cCyan;
    starCol[i * 3] = c.r;
    starCol[i * 3 + 1] = c.g;
    starCol[i * 3 + 2] = c.b;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
  const starField = new THREE.Points(
    starGeo,
    new THREE.PointsMaterial({
      size: 0.055,
      vertexColors: true,
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  scene.add(starField);

  // --- 10. Responsive framing & resize handling ---
  let isDesktop = window.innerWidth >= 960;
  function resize() {
    const rect = mount.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();

    isDesktop = window.innerWidth >= 960;
    if (isDesktop) {
      stageGroup.position.set(1.52, 0.56, 0);
      stageGroup.scale.setScalar(0.92);
    } else {
      stageGroup.position.set(0, -0.02, 0);
      stageGroup.scale.setScalar(0.86);
    }
  }
  resize();
  window.addEventListener('resize', resize, { passive: true });

  // --- 11. Pointer parallax + smooth drag-to-orbit ---
  let targetRotY = 0;
  let targetRotX = 0;
  let currentRotY = 0;
  let currentRotX = 0;
  let dragOffsetY = 0;
  let dragOffsetX = 0;
  let isDragging = false;
  let lastX = 0;
  let lastY = 0;

  root.addEventListener(
    'pointermove',
    (e) => {
      if (reducedMotion) return;
      if (isDragging) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        dragOffsetY += dx * 0.0065;
        dragOffsetX = Math.max(-0.42, Math.min(0.45, dragOffsetX + dy * 0.0045));
        return;
      }
      const rect = root.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2;
      const ny = ((e.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2;
      targetRotY = nx * 0.24;
      targetRotX = ny * 0.14;
    },
    { passive: true }
  );

  mount.addEventListener('pointerdown', (e) => {
    if (reducedMotion) return;
    isDragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    mount.classList.add('is-dragging');
    try {
      mount.setPointerCapture(e.pointerId);
    } catch (_) {}
  });

  function endDrag(e) {
    if (!isDragging) return;
    isDragging = false;
    mount.classList.remove('is-dragging');
    try {
      if (e && e.pointerId != null) mount.releasePointerCapture(e.pointerId);
    } catch (_) {}
  }
  mount.addEventListener('pointerup', endDrag);
  mount.addEventListener('pointercancel', endDrag);

  // --- 12. Render loop (pauses when offscreen) ---
  const phoneTargetLocal = new THREE.Vector3();
  const satLocal = new THREE.Vector3();
  const midLocal = new THREE.Vector3();
  const tmpPoint = new THREE.Vector3();

  let running = true;
  let elapsed = 1.6; // start at a vivid, well-composed orbital angle immediately
  let lastTime = performance.now();

  function updateScene(t) {
    // Gentle continuous planetary rotation
    planetMesh.rotation.y = t * 0.14;
    wireMesh.rotation.y = t * 0.14;
    dotPoints.rotation.y = t * 0.14;
    coreGroup.position.y = 0.28 + Math.sin(t * 0.9) * 0.055;

    // Subtle hover on the phone receiver
    phoneGroup.position.y = -1.16 + Math.sin(t * 1.3 + 1.0) * 0.032;

    // Smooth camera orbit + parallax + user drag
    currentRotY += (targetRotY + dragOffsetY - currentRotY) * 0.06;
    currentRotX += (targetRotX + dragOffsetX - currentRotX) * 0.06;

    const autoOrbit = reducedMotion ? 0.12 : Math.sin(t * 0.22) * 0.24;
    const camDist = isDesktop ? 9.1 : 8.8;
    const camAngleY = autoOrbit + currentRotY;
    const camElev = (isDesktop ? 1.55 : 1.75) + currentRotX * 2.2;

    camera.position.set(
      Math.sin(camAngleY) * camDist,
      camElev,
      Math.cos(camAngleY) * camDist
    );
    camera.lookAt(isDesktop ? 0.35 : 0, isDesktop ? 0.02 : -0.14, 0);

    // Move satellites along their tilted orbital paths
    satellites.forEach((s) => {
      const a = t * s.cfg.speed + s.cfg.phase;
      const x = Math.cos(a) * s.cfg.radius;
      const z = Math.sin(a) * s.cfg.radius;
      s.sat.position.set(x, 0, z);
      s.sat.lookAt(0, 0, 0);

      // Trail arc follows directly behind the satellite
      // TorusGeometry in XY rotated +PI/2 around X maps angle theta -> (cos(theta), 0, sin(theta))
      s.trailArc.rotation.z = s.cfg.speed > 0 ? -(a - Math.PI * 0.48) : -a;
    });

    // Update matrices so satellite positions transform accurately into stageGroup space
    stageGroup.updateMatrixWorld(true);
    phoneTargetLocal.copy(phoneGroup.position).add(new THREE.Vector3(0, 0.24, 0));

    // Update animated neon signal-beam arcs + travelling pulses
    beams.forEach((b, idx) => {
      const s = satellites[b.satIndex];
      s.sat.getWorldPosition(satLocal);
      stageGroup.worldToLocal(satLocal);

      midLocal.addVectors(satLocal, phoneTargetLocal).multiplyScalar(0.5);
      midLocal.y += 0.95 + idx * 0.22;
      midLocal.z += 0.35;

      b.curve.v0.copy(satLocal);
      b.curve.v1.copy(midLocal);
      b.curve.v2.copy(phoneTargetLocal);

      for (let i = 0; i <= b.segs; i++) {
        b.curve.getPoint(i / b.segs, tmpPoint);
        b.posArr[i * 3] = tmpPoint.x;
        b.posArr[i * 3 + 1] = tmpPoint.y;
        b.posArr[i * 3 + 2] = tmpPoint.z;
      }
      b.geo.attributes.position.needsUpdate = true;

      const u = (t * (0.42 + idx * 0.08) + idx * 0.33) % 1;
      b.curve.getPoint(u, tmpPoint);
      b.pulse.position.copy(tmpPoint);
      const pulseScale = 0.28 + Math.sin(u * Math.PI) * 0.22;
      b.pulse.scale.set(pulseScale, pulseScale, 1);
    });

    // Pedestal signal ripples radiating from the phone receiver
    rippleRings.forEach((r) => {
      const u = (t * 0.45 + r.offset) % 1;
      const sc = 0.8 + u * 2.8;
      r.mesh.scale.set(sc, sc, 1);
      r.mesh.material.opacity = (1 - u) * 0.55;
    });

    // Gentle drift of star field & dynamic light shimmer
    starField.rotation.y = t * 0.025;
    corePool.material.opacity = 0.38 + Math.sin(t * 1.4) * 0.08;
    cyanLight.intensity = 17 + Math.sin(t * 1.1) * 3.0;
    violetLight.intensity = 15 + Math.cos(t * 0.9) * 3.0;
  }

  function frame(now) {
    if (!running) return;
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    if (!reducedMotion) elapsed += dt;
    updateScene(elapsed);
    renderer.render(scene, camera);
    if (!reducedMotion) requestAnimationFrame(frame);
  }

  // Pause WebGL loop when hero scrolls out of viewport
  if ('IntersectionObserver' in window && !reducedMotion) {
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries.some((en) => en.isIntersecting);
        if (visible && !running) {
          running = true;
          lastTime = performance.now();
          requestAnimationFrame(frame);
        } else if (!visible && running) {
          running = false;
        }
      },
      { threshold: 0.02 }
    );
    io.observe(root);
  }

  // Render initial vivid frame immediately
  updateScene(elapsed);
  renderer.render(scene, camera);
  if (!reducedMotion) {
    requestAnimationFrame(frame);
  }
})();
