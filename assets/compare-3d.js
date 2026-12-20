/* Full Duplex 3D Carrier Bot & Bolt-On Stage (Three.js ESM)
   Interactive studio stage on /compare/ powered directly by data/tracker.json.
   Original glossy 3D carrier bot characters (no trademarked logos) + animated
   satellite-to-cell capability bolt-ons (Texts, Apps & light data, App calls,
   Emergency SOS, and Starlink/Skylo orbital ring) that physically snap on/off
   as the visitor switches carriers.
   Caps DPR at 2, pauses offscreen, honours prefers-reduced-motion, degrades cleanly. */
import * as THREE from './vendor/three.module.min.js';

(function initCompare3D() {
  const root = document.getElementById('cmp-3d');
  if (!root) return;

  const dataEl = document.getElementById('cmp-3d-data');
  if (!dataEl) return;

  let carriers = [];
  try {
    carriers = JSON.parse(dataEl.textContent || '[]');
  } catch (e) {
    return;
  }
  if (!carriers.length) return;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // --- DOM references ---
  const pills = Array.from(root.querySelectorAll('.c3d-pill'));
  const mount = root.querySelector('.c3d-canvas-wrap');
  const hudTitle = root.querySelector('[data-c3d="title"]');
  const hudCountry = root.querySelector('[data-c3d="country"]');
  const hudSat = root.querySelector('[data-c3d="sat"]');
  const hudCount = root.querySelector('[data-c3d="count"]');
  const hudBolts = root.querySelector('[data-c3d="bolts"]');
  const hudPrice = root.querySelector('[data-c3d="price"]');
  const hudVoice = root.querySelector('[data-c3d="voice"]');
  const hudPhones = root.querySelector('[data-c3d="phones"]');
  const hudTracker = root.querySelector('[data-c3d="tracker"]');
  const hudChecked = root.querySelector('[data-c3d="checked"]');
  const hudCard = root.querySelector('.c3d-hud');

  let activeIdx = 0;

  function escHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function updateHUD(c) {
    root.style.setProperty('--c3d-col', c.color);
    root.style.setProperty('--c3d-acc', c.accent);

    if (hudTitle) hudTitle.textContent = c.name;
    if (hudCountry) hudCountry.textContent = c.country;
    if (hudSat) {
      hudSat.textContent = c.satellite + ' orbital ring';
      hudSat.className = 'c3d-sat-pill ' + (c.satellite.toLowerCase() === 'skylo' ? 'is-skylo' : 'is-starlink');
    }

    const boltDefs = [
      { key: 'texts', label: 'Texts (SMS/MMS/RCS)', col: '#38bdf8', text: c.caps.texts },
      { key: 'apps', label: 'Apps & light data', col: '#60a5fa', text: c.caps.apps },
      { key: 'app_calls', label: 'Calls through apps', col: '#c084fc', text: c.caps.app_calls },
      { key: 'emergency', label: 'Emergency', col: '#f59e0b', text: c.caps.emergency },
    ];
    const activeCount = boltDefs.filter((b) => c.bolts[b.key]).length;
    if (hudCount) {
      hudCount.textContent = activeCount + ' of 4 bolt-ons active';
    }

    if (hudBolts) {
      hudBolts.innerHTML = boltDefs
        .map((b) => {
          const on = !!c.bolts[b.key];
          return (
            '<li class="c3d-bolt-row ' +
            (on ? 'is-on' : 'is-off') +
            '" style="--b-col:' +
            b.col +
            '">' +
            '<span class="c3d-bolt-head">' +
            '<span class="c3d-bolt-dot" aria-hidden="true"></span>' +
            '<span class="c3d-bolt-name">' +
            escHtml(b.label) +
            '</span>' +
            '<span class="c3d-bolt-state">' +
            (on ? 'ACTIVE' : 'OFF') +
            '</span>' +
            '</span>' +
            '<span class="c3d-bolt-desc">' +
            escHtml(b.text) +
            '</span>' +
            '</li>'
          );
        })
        .join('');
    }

    if (hudPrice) hudPrice.textContent = c.caps.price || 'Not stated';
    if (hudVoice) hudVoice.textContent = c.caps.voice || 'Not stated';
    if (hudPhones) {
      hudPhones.href = c.phones_href;
      hudPhones.textContent = c.phones_label;
    }
    if (hudTracker) {
      hudTracker.href = c.tracker_href;
      hudTracker.textContent = c.country + ' tracker';
    }
    if (hudChecked) hudChecked.textContent = 'Checked ' + c.checked;

    if (hudCard && !reducedMotion) {
      hudCard.classList.remove('is-pulse');
      void hudCard.offsetWidth;
      hudCard.classList.add('is-pulse');
    }

    pills.forEach((btn, i) => {
      const sel = i === activeIdx;
      btn.setAttribute('aria-selected', sel ? 'true' : 'false');
      btn.classList.toggle('is-active', sel);
    });
  }

  // Hook up pills early so HUD works even if WebGL falls back
  let onCarrierChange3D = null;
  function selectCarrier(idx) {
    if (idx < 0 || idx >= carriers.length) return;
    activeIdx = idx;
    const c = carriers[idx];
    updateHUD(c);
    if (onCarrierChange3D) onCarrierChange3D(c);
  }

  pills.forEach((btn, i) => {
    btn.addEventListener('click', () => selectCarrier(i));
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        const next = (i + 1) % carriers.length;
        pills[next].focus();
        selectCarrier(next);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const prev = (i - 1 + carriers.length) % carriers.length;
        pills[prev].focus();
        selectCarrier(prev);
      }
    });
  });

  // Initial HUD populate
  updateHUD(carriers[0]);

  if (!mount) return;

  // --- WebGL / Three.js setup ---
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
  } catch (err) {
    root.classList.add('c3d-fallback');
    return;
  }
  if (!renderer.getContext()) {
    root.classList.add('c3d-fallback');
    return;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.22;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.className = 'c3d-canvas';
  renderer.domElement.setAttribute('aria-hidden', 'true');
  mount.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x040711, 0.048);

  const camera = new THREE.PerspectiveCamera(35, 4 / 3, 0.1, 80);

  // --- Procedural Studio Light-Box Environment (makes clearcoat glossy bots pop!) ---
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x060b16);
  const envGeo = new THREE.PlaneGeometry(1, 1);
  const addLightCard = (col, inten, pos, scale, rot) => {
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(inten), side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(envGeo, m);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.scale.set(scale[0], scale[1], 1);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    envScene.add(mesh);
  };
  addLightCard(0xffffff, 2.8, [0, 6, 2], [9, 3.5], [Math.PI / 2, 0, 0]);
  addLightCard(0x7dd3fc, 2.2, [-6, 2.5, 3], [5, 6], [0, Math.PI / 2.4, 0]);
  addLightCard(0xc084fc, 1.8, [6, 2.2, 2], [5, 5], [0, -Math.PI / 2.4, 0]);
  addLightCard(0x38bdf8, 1.4, [0, 1.5, -6], [8, 3], [0, 0, 0]);
  const envRT = pmrem.fromScene(envScene, 0.04);
  scene.environment = envRT.texture;
  pmrem.dispose();

  // --- Textures ---
  function makeGlowTexture(innerRgba, midRgba, size = 128) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0.0, innerRgba);
    g.addColorStop(0.3, midRgba);
    g.addColorStop(0.68, 'rgba(0,0,0,0.06)');
    g.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  const texWhiteGlow = makeGlowTexture('rgba(255,255,255,1)', 'rgba(186,230,253,0.55)');
  const texCyanGlow = makeGlowTexture('rgba(224,247,255,1)', 'rgba(56,189,248,0.65)');
  const texVioletGlow = makeGlowTexture('rgba(243,232,255,1)', 'rgba(168,85,247,0.65)');
  const texAmberGlow = makeGlowTexture('rgba(254,243,199,1)', 'rgba(245,158,11,0.7)');

  function makePedestalTexture(size = 512) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    const cx = size / 2;
    const cy = size / 2;
    const bg = ctx.createRadialGradient(cx, cy, size * 0.04, cx, cy, size * 0.5);
    bg.addColorStop(0, '#16223b');
    bg.addColorStop(0.5, '#0b1222');
    bg.addColorStop(0.85, '#070b15');
    bg.addColorStop(1, '#04070e');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1.5;
    [0.18, 0.30, 0.41, 0.465].forEach((r) => {
      ctx.beginPath();
      ctx.arc(cx, cy, size * r, 0, Math.PI * 2);
      ctx.stroke();
    });

    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const r1 = size * (i % 4 === 0 ? 0.415 : 0.435);
      const r2 = size * 0.46;
      ctx.strokeStyle = i % 4 === 0 ? 'rgba(186, 230, 253, 0.32)' : 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = i % 4 === 0 ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  // --- Lights ---
  const hemi = new THREE.HemisphereLight(0xd8ecff, 0x0a1022, 0.85);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xf8fbff, 1.85);
  keyLight.position.set(3.5, 6.2, 5.0);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x7dd3fc, 1.15);
  rimLight.position.set(-4.5, 3.8, -3.5);
  scene.add(rimLight);

  const carrierColorCurr = new THREE.Color(carriers[0].color);
  const carrierColorTgt = new THREE.Color(carriers[0].color);
  const carrierAccentCurr = new THREE.Color(carriers[0].accent);
  const carrierAccentTgt = new THREE.Color(carriers[0].accent);

  const carrierKeyLight = new THREE.PointLight(carrierColorCurr.getHex(), 4.2, 12, 1.5);
  carrierKeyLight.position.set(0, 1.4, 2.4);
  scene.add(carrierKeyLight);

  const pedestalGlowLight = new THREE.PointLight(carrierColorCurr.getHex(), 3.2, 8, 1.6);
  pedestalGlowLight.position.set(0, -0.45, 0.6);
  scene.add(pedestalGlowLight);

  // --- Root Stage Group ---
  const stage = new THREE.Group();
  stage.position.set(0, -0.1, 0);
  scene.add(stage);

  // --- Curved Slatted Studio Backdrop (sibling to hero-3d.js) ---
  const backdropGroup = new THREE.Group();
  const slatGeo = new THREE.BoxGeometry(0.11, 5.6, 0.08);
  const slatMat = new THREE.MeshStandardMaterial({
    color: 0x0b1220,
    metalness: 0.55,
    roughness: 0.35,
  });
  const slatCount = 29;
  for (let i = 0; i < slatCount; i++) {
    const t = i / (slatCount - 1) - 0.5;
    const angle = t * 1.45;
    const r = 5.4;
    const slat = new THREE.Mesh(slatGeo, slatMat);
    slat.position.set(Math.sin(angle) * r, 0.95, -Math.cos(angle) * r + 1.5);
    slat.rotation.y = -angle;
    backdropGroup.add(slat);
  }
  stage.add(backdropGroup);

  // Soft carrier-tinted backdrop glow sprite behind bot
  const backGlowMat = new THREE.SpriteMaterial({
    map: texWhiteGlow,
    color: carrierColorCurr.clone(),
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const backGlow = new THREE.Sprite(backGlowMat);
  backGlow.position.set(0, 0.85, -2.2);
  backGlow.scale.set(6.2, 5.2, 1);
  stage.add(backGlow);

  // --- Glossy Circular Obsidian Pedestal ---
  const pedGroup = new THREE.Group();
  pedGroup.position.set(0, -1.02, 0);
  stage.add(pedGroup);

  const pedTopMat = new THREE.MeshStandardMaterial({
    map: makePedestalTexture(512),
    metalness: 0.62,
    roughness: 0.22,
  });
  const pedSideMat = new THREE.MeshStandardMaterial({
    color: 0x090f1d,
    metalness: 0.72,
    roughness: 0.28,
  });
  const pedCyl = new THREE.Mesh(
    new THREE.CylinderGeometry(2.15, 2.38, 0.28, 64),
    [pedSideMat, pedTopMat, pedSideMat]
  );
  pedGroup.add(pedCyl);

  const pedRingOuterMat = new THREE.MeshBasicMaterial({
    color: carrierColorCurr.clone(),
    transparent: true,
    opacity: 0.92,
  });
  const pedRingOuter = new THREE.Mesh(new THREE.TorusGeometry(2.17, 0.022, 12, 96), pedRingOuterMat);
  pedRingOuter.rotation.x = Math.PI / 2;
  pedRingOuter.position.y = 0.145;
  pedGroup.add(pedRingOuter);

  const pedRingInnerMat = new THREE.MeshBasicMaterial({
    color: carrierAccentCurr.clone(),
    transparent: true,
    opacity: 0.52,
  });
  const pedRingInner = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.012, 10, 72), pedRingInnerMat);
  pedRingInner.rotation.x = Math.PI / 2;
  pedRingInner.position.y = 0.146;
  pedGroup.add(pedRingInner);

  // Floor glow pool under pedestal
  const floorPoolMat = new THREE.SpriteMaterial({
    map: texWhiteGlow,
    color: carrierColorCurr.clone(),
    transparent: true,
    opacity: 0.28,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const floorPool = new THREE.Sprite(floorPoolMat);
  floorPool.position.set(0, -1.16, 0.15);
  floorPool.scale.set(6.4, 2.2, 1);
  stage.add(floorPool);

  // --- Original Glossy 3D Carrier Bot Character (Zero Trademarked Logos) ---
  const botRoot = new THREE.Group();
  botRoot.position.set(0, -0.82, 0);
  stage.add(botRoot);

  const botBodyMat = new THREE.MeshPhysicalMaterial({
    color: carrierColorCurr.clone(),
    metalness: 0.34,
    roughness: 0.16,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    reflectivity: 1.0,
    emissive: carrierColorCurr.clone(),
    emissiveIntensity: 0.14,
  });

  const botTrimMat = new THREE.MeshPhysicalMaterial({
    color: 0x0f172a,
    metalness: 0.72,
    roughness: 0.22,
    clearcoat: 0.8,
  });

  const botVisorMat = new THREE.MeshPhysicalMaterial({
    color: 0x050914,
    metalness: 0.25,
    roughness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
  });

  const botAccentEmissiveMat = new THREE.MeshBasicMaterial({
    color: carrierAccentCurr.clone(),
  });

  // Hover thruster ring beneath body
  const hoverRing = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.028, 12, 48), botAccentEmissiveMat);
  hoverRing.rotation.x = Math.PI / 2;
  hoverRing.position.y = 0.08;
  botRoot.add(hoverRing);

  const hoverGlowMat = new THREE.SpriteMaterial({
    map: texWhiteGlow,
    color: carrierColorCurr.clone(),
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const hoverGlow = new THREE.Sprite(hoverGlowMat);
  hoverGlow.position.set(0, 0.06, 0);
  hoverGlow.scale.set(1.45, 0.55, 1);
  botRoot.add(hoverGlow);

  // Cute rounded glossy torso
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.46, 0.34, 20, 36), botBodyMat);
  torso.position.y = 0.58;
  torso.scale.set(1.06, 0.96, 0.94);
  botRoot.add(torso);

  // Dark collar & chest core badge (abstract signal bar, not any brand logo)
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.055, 12, 40), botTrimMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 1.0;
  botRoot.add(collar);

  const chestPlate = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.16, 10, 20), botTrimMat);
  chestPlate.rotation.z = Math.PI / 2;
  chestPlate.position.set(0, 0.62, 0.43);
  chestPlate.scale.set(0.85, 1.0, 0.45);
  botRoot.add(chestPlate);

  const chestCore = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.13, 8, 16), botAccentEmissiveMat);
  chestCore.rotation.z = Math.PI / 2;
  chestCore.position.set(0, 0.62, 0.468);
  botRoot.add(chestCore);

  // Floating glossy arms
  const armGeo = new THREE.CapsuleGeometry(0.125, 0.28, 12, 24);
  const leftArm = new THREE.Mesh(armGeo, botBodyMat);
  leftArm.position.set(-0.67, 0.62, 0.04);
  leftArm.rotation.z = 0.22;
  botRoot.add(leftArm);

  const rightArm = new THREE.Mesh(armGeo, botBodyMat);
  rightArm.position.set(0.67, 0.62, 0.04);
  rightArm.rotation.z = -0.22;
  botRoot.add(rightArm);

  // Head group (tilts subtly toward pointer!)
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.44, 0);
  botRoot.add(headGroup);

  // Rounded squircle-ish glossy head shell
  const headShell = new THREE.Mesh(new THREE.SphereGeometry(0.58, 40, 32), botBodyMat);
  headShell.scale.set(1.16, 0.92, 0.98);
  headGroup.add(headShell);

  // Glossy dark curved face visor inset
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.515, 36, 28), botVisorMat);
  visor.scale.set(1.06, 0.72, 0.72);
  visor.position.set(0, -0.01, 0.24);
  headGroup.add(visor);

  // Subtle glowing visor rim arc
  const visorRim = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.014, 10, 48), botAccentEmissiveMat);
  visorRim.scale.set(1.18, 0.78, 1);
  visorRim.position.set(0, -0.01, 0.45);
  headGroup.add(visorRim);

  // Expressive glowing eyes (pill capsules that blink!)
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xeef9ff });
  const eyeGeo = new THREE.CapsuleGeometry(0.068, 0.11, 10, 18);
  const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
  leftEye.position.set(-0.2, 0.03, 0.59);
  leftEye.rotation.z = 0.06;
  headGroup.add(leftEye);

  const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
  rightEye.position.set(0.2, 0.03, 0.59);
  rightEye.rotation.z = -0.06;
  headGroup.add(rightEye);

  const leftEyeGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texCyanGlow,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  leftEyeGlow.position.set(-0.2, 0.03, 0.63);
  leftEyeGlow.scale.set(0.44, 0.44, 1);
  headGroup.add(leftEyeGlow);

  const rightEyeGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texCyanGlow,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  rightEyeGlow.position.set(0.2, 0.03, 0.63);
  rightEyeGlow.scale.set(0.44, 0.44, 1);
  headGroup.add(rightEyeGlow);

  // Cute glossy ear pods on sides of head
  const earGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.12, 28);
  const leftEar = new THREE.Mesh(earGeo, botTrimMat);
  leftEar.rotation.z = Math.PI / 2;
  leftEar.position.set(-0.68, 0.02, 0);
  headGroup.add(leftEar);

  const rightEar = new THREE.Mesh(earGeo, botTrimMat);
  rightEar.rotation.z = Math.PI / 2;
  rightEar.position.set(0.68, 0.02, 0);
  headGroup.add(rightEar);

  const earRingGeo = new THREE.TorusGeometry(0.145, 0.018, 10, 32);
  const leftEarRing = new THREE.Mesh(earRingGeo, botAccentEmissiveMat);
  leftEarRing.rotation.y = Math.PI / 2;
  leftEarRing.position.set(-0.74, 0.02, 0);
  headGroup.add(leftEarRing);

  const rightEarRing = new THREE.Mesh(earRingGeo, botAccentEmissiveMat);
  rightEarRing.rotation.y = Math.PI / 2;
  rightEarRing.position.set(0.74, 0.02, 0);
  headGroup.add(rightEarRing);

  // Signal antenna on top of head
  const antStem = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.034, 0.34, 14), botTrimMat);
  antStem.position.set(0, 0.66, 0);
  headGroup.add(antStem);

  const antOrb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 20, 16), botAccentEmissiveMat);
  antOrb.position.set(0, 0.85, 0);
  headGroup.add(antOrb);

  const antGlowMat = new THREE.SpriteMaterial({
    map: texWhiteGlow,
    color: carrierAccentCurr.clone(),
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const antGlow = new THREE.Sprite(antGlowMat);
  antGlow.position.set(0, 0.85, 0);
  antGlow.scale.set(0.45, 0.45, 1);
  headGroup.add(antGlow);

  // =========================================================================
  // --- SATELLITE PARTNER ORBITAL RING (Starlink Cyan / Skylo Violet-Gold) ---
  // =========================================================================
  const orbitGroup = new THREE.Group();
  orbitGroup.position.set(0, 1.48, 0);
  orbitGroup.rotation.set(0.24, 0, -0.14);
  stage.add(orbitGroup);

  const satRingCurr = new THREE.Color(0x38bdf8);
  const satRingTgt = new THREE.Color(0x38bdf8);
  const satRingMat = new THREE.MeshBasicMaterial({
    color: satRingCurr.clone(),
    transparent: true,
    opacity: 0.78,
  });
  const satRing = new THREE.Mesh(new THREE.TorusGeometry(1.72, 0.017, 12, 96), satRingMat);
  satRing.rotation.x = Math.PI / 2;
  orbitGroup.add(satRing);

  const satRingGlowMat = new THREE.MeshBasicMaterial({
    color: satRingCurr.clone(),
    transparent: true,
    opacity: 0.22,
  });
  const satRingGlow = new THREE.Mesh(new THREE.TorusGeometry(1.72, 0.055, 10, 80), satRingGlowMat);
  satRingGlow.rotation.x = Math.PI / 2;
  orbitGroup.add(satRingGlow);

  // Miniature 3D satellite node orbiting the overhead ring
  const satNode = new THREE.Group();
  orbitGroup.add(satNode);
  const satBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.16, 0.07, 0.11),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.8, roughness: 0.2 })
  );
  satNode.add(satBody);
  const panelMat = new THREE.MeshStandardMaterial({
    color: 0x1d4ed8,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.55,
    metalness: 0.6,
    roughness: 0.2,
  });
  const panelL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.015, 0.09), panelMat);
  panelL.position.x = -0.22;
  satNode.add(panelL);
  const panelR = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.015, 0.09), panelMat);
  panelR.position.x = 0.22;
  satNode.add(panelR);
  const satNodeGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texCyanGlow,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  satNodeGlow.scale.set(0.62, 0.62, 1);
  satNode.add(satNodeGlow);

  // =========================================================================
  // --- 4 ANIMATED SATELLITE-TO-CELL BOLT-ON MODULES ---
  // =========================================================================
  function makeTether(fromVec, toVec, hexColor) {
    const mid = fromVec.clone().lerp(toVec, 0.5);
    mid.y += 0.22;
    const curve = new THREE.QuadraticBezierCurve3(fromVec, mid, toVec);
    const geo = new THREE.TubeGeometry(curve, 24, 0.012, 8, false);
    const mat = new THREE.MeshBasicMaterial({
      color: hexColor,
      transparent: true,
      opacity: 0.55,
    });
    return new THREE.Mesh(geo, mat);
  }

  // 1) TEXTS BOLT-ON (Front-Left): glowing cyan rounded message bubble + 3 text bars
  const boltTexts = new THREE.Group();
  const textsDockPos = new THREE.Vector3(-1.58, 0.36, 0.62);
  const textsSpawnPos = new THREE.Vector3(-2.55, 0.95, 1.15);
  boltTexts.position.copy(textsDockPos);
  stage.add(boltTexts);

  const msgShell = new THREE.Mesh(
    new THREE.BoxGeometry(0.62, 0.42, 0.14),
    new THREE.MeshPhysicalMaterial({
      color: 0x0c243c,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.45,
      metalness: 0.25,
      roughness: 0.12,
      clearcoat: 1.0,
    })
  );
  boltTexts.add(msgShell);

  const msgFrame = new THREE.Mesh(
    new THREE.BoxGeometry(0.65, 0.45, 0.11),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, wireframe: false, transparent: true, opacity: 0.35 })
  );
  boltTexts.add(msgFrame);

  // Tail of speech bubble
  const msgTail = new THREE.Mesh(
    new THREE.ConeGeometry(0.08, 0.15, 4),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
  );
  msgTail.position.set(0.22, -0.24, 0);
  msgTail.rotation.z = -2.45;
  boltTexts.add(msgTail);

  // 3 glowing message bars inside bubble
  const barMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe });
  [
    { w: 0.38, y: 0.09, x: -0.04 },
    { w: 0.32, y: 0.0, x: -0.07 },
    { w: 0.22, y: -0.09, x: -0.12 },
  ].forEach((b) => {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(b.w, 0.042, 0.025), barMat);
    bar.position.set(b.x, b.y, 0.078);
    boltTexts.add(bar);
  });

  const textsGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texCyanGlow,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  textsGlow.scale.set(1.35, 1.05, 1);
  boltTexts.add(textsGlow);

  const tetherTexts = makeTether(new THREE.Vector3(-0.62, 0.05, 0.12), textsDockPos, 0x38bdf8);
  stage.add(tetherTexts);

  // 2) APPS & LIGHT DATA BOLT-ON (Front-Right): floating 2x2 glowing app-tile cluster
  const boltApps = new THREE.Group();
  const appsDockPos = new THREE.Vector3(1.58, 0.44, 0.56);
  const appsSpawnPos = new THREE.Vector3(2.55, 1.05, 1.1);
  boltApps.position.copy(appsDockPos);
  stage.add(boltApps);

  const tileColors = [0x38bdf8, 0x60a5fa, 0x818cf8, 0x22d3ee];
  const tileOffsets = [
    [-0.17, 0.17, 0.02],
    [0.17, 0.17, -0.02],
    [-0.17, -0.17, -0.02],
    [0.17, -0.17, 0.02],
  ];
  const appTiles = [];
  tileOffsets.forEach((off, idx) => {
    const tile = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.24, 0.09),
      new THREE.MeshPhysicalMaterial({
        color: 0x0f1f3d,
        emissive: tileColors[idx],
        emissiveIntensity: 0.62,
        metalness: 0.3,
        roughness: 0.12,
        clearcoat: 1.0,
      })
    );
    tile.position.set(off[0], off[1], off[2]);
    boltApps.add(tile);
    appTiles.push(tile);
  });

  const appsRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.42, 0.014, 10, 48),
    new THREE.MeshBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.65 })
  );
  appsRing.rotation.x = 0.35;
  appsRing.rotation.y = -0.35;
  boltApps.add(appsRing);

  const appsGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texCyanGlow,
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  appsGlow.scale.set(1.35, 1.35, 1);
  boltApps.add(appsGlow);

  const tetherApps = makeTether(new THREE.Vector3(0.62, 0.08, 0.12), appsDockPos, 0x60a5fa);
  stage.add(tetherApps);

  // 3) CALLS THROUGH APPS BOLT-ON (Concentric glowing violet-cyan audio-wave halo)
  const boltCalls = new THREE.Group();
  const callsDockPos = new THREE.Vector3(0, 0.64, -0.05);
  const callsSpawnPos = new THREE.Vector3(0, 1.45, -0.65);
  boltCalls.position.copy(callsDockPos);
  stage.add(boltCalls);

  const waveRing1 = new THREE.Mesh(
    new THREE.TorusGeometry(1.06, 0.024, 12, 64),
    new THREE.MeshBasicMaterial({ color: 0xc084fc, transparent: true, opacity: 0.85 })
  );
  waveRing1.rotation.x = Math.PI / 2 - 0.18;
  boltCalls.add(waveRing1);

  const waveRing2 = new THREE.Mesh(
    new THREE.TorusGeometry(1.26, 0.014, 10, 64),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.55 })
  );
  waveRing2.rotation.x = Math.PI / 2 + 0.16;
  boltCalls.add(waveRing2);

  // Two small glowing audio-wave arc pods flanking the bot
  [-1.08, 1.08].forEach((xSide) => {
    const pod = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.055, 0.18, 8, 16),
      new THREE.MeshBasicMaterial({ color: 0xd8b4fe })
    );
    pod.position.set(xSide, 0.06, 0.15);
    boltCalls.add(pod);
  });

  const callsGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texVioletGlow,
      transparent: true,
      opacity: 0.48,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  callsGlow.scale.set(2.5, 1.2, 1);
  boltCalls.add(callsGlow);

  // 4) EMERGENCY SOS BEACON BOLT-ON (Front-Right Pedestal Rim): pulsing warm-amber pod
  const boltEmergency = new THREE.Group();
  const emDockPos = new THREE.Vector3(1.22, -0.78, 1.22);
  const emSpawnPos = new THREE.Vector3(1.85, -0.1, 1.95);
  boltEmergency.position.copy(emDockPos);
  stage.add(boltEmergency);

  const emBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.29, 0.14, 28),
    botTrimMat
  );
  boltEmergency.add(emBase);

  const emDomeMat = new THREE.MeshPhysicalMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.95,
    metalness: 0.15,
    roughness: 0.1,
    clearcoat: 1.0,
  });
  const emDome = new THREE.Mesh(new THREE.SphereGeometry(0.17, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.62), emDomeMat);
  emDome.position.y = 0.07;
  boltEmergency.add(emDome);

  const emPulseRingMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.78,
  });
  const emPulseRing = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.018, 10, 48), emPulseRingMat);
  emPulseRing.rotation.x = Math.PI / 2;
  emPulseRing.position.y = 0.02;
  boltEmergency.add(emPulseRing);

  const emGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texAmberGlow,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  emGlow.position.y = 0.16;
  emGlow.scale.set(1.05, 1.05, 1);
  boltEmergency.add(emGlow);

  // Subtle floating studio signal motes
  const moteCount = 46;
  const motePos = new Float32Array(moteCount * 3);
  for (let i = 0; i < moteCount; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 1.4 + Math.random() * 2.8;
    motePos[i * 3] = Math.cos(a) * r;
    motePos[i * 3 + 1] = -0.9 + Math.random() * 3.4;
    motePos[i * 3 + 2] = Math.sin(a) * r * 0.85;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  const moteMat = new THREE.PointsMaterial({
    color: 0xbae6fd,
    size: 0.045,
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const motes = new THREE.Points(moteGeo, moteMat);
  stage.add(motes);

  // --- Bolt-on spring state machine ---
  const boltStates = [
    { key: 'texts', group: boltTexts, tether: tetherTexts, dock: textsDockPos, spawn: textsSpawnPos, delay: 0.06, active: false, prog: 0, startAt: 0 },
    { key: 'apps', group: boltApps, tether: tetherApps, dock: appsDockPos, spawn: appsSpawnPos, delay: 0.16, active: false, prog: 0, startAt: 0 },
    { key: 'app_calls', group: boltCalls, tether: null, dock: callsDockPos, spawn: callsSpawnPos, delay: 0.26, active: false, prog: 0, startAt: 0 },
    { key: 'emergency', group: boltEmergency, tether: null, dock: emDockPos, spawn: emSpawnPos, delay: 0.34, active: false, prog: 0, startAt: 0 },
  ];

  let botBounce = 1; // 0 -> 1 spring entrance on carrier switch
  let switchTime = performance.now() * 0.001;

  function applyCarrier3D(c, instant = false) {
    carrierColorTgt.set(c.color);
    carrierAccentTgt.set(c.accent);
    const isSkylo = c.satellite.toLowerCase() === 'skylo';
    satRingTgt.set(isSkylo ? 0xc084fc : 0x38bdf8);
    satNodeGlow.material.map = isSkylo ? texAmberGlow : texCyanGlow;
    panelMat.emissive.set(isSkylo ? 0xf59e0b : 0x38bdf8);

    const nowS = performance.now() * 0.001;
    switchTime = nowS;
    botBounce = instant || reducedMotion ? 1 : 0;

    boltStates.forEach((b) => {
      const want = !!c.bolts[b.key];
      b.active = want;
      b.startAt = nowS + (instant || reducedMotion ? 0 : b.delay);
      if (instant || reducedMotion) {
        b.prog = want ? 1 : 0;
      } else if (want) {
        // Re-snap cleanly from 0 so the user sees the bolt-on pop in for the new carrier!
        b.prog = 0;
      }
    });
  }

  onCarrierChange3D = (c) => applyCarrier3D(c, false);
  applyCarrier3D(carriers[0], true);

  // --- Resize handler ---
  function resize() {
    const rect = mount.getBoundingClientRect();
    const w = Math.max(260, Math.floor(rect.width));
    const h = Math.max(260, Math.floor(rect.height));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const asp = w / h;
    const camZ = asp < 0.95 ? 7.9 : asp < 1.15 ? 7.2 : 6.45;
    camera.position.set(0, 1.38, camZ);
    camera.lookAt(0, 0.32, 0);
    camera.updateProjectionMatrix();
  }
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(mount);

  // --- Pointer parallax + drag-to-orbit ---
  let ptrX = 0;
  let ptrY = 0;
  let dragYaw = 0;
  let dragPitch = 0;
  let isDragging = false;
  let lastX = 0;
  let lastY = 0;

  mount.addEventListener('pointerdown', (e) => {
    isDragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    mount.setPointerCapture && mount.setPointerCapture(e.pointerId);
  });
  window.addEventListener('pointerup', () => {
    isDragging = false;
  });
  mount.addEventListener('pointermove', (e) => {
    const r = mount.getBoundingClientRect();
    ptrX = ((e.clientX - r.left) / r.width - 0.5) * 2;
    ptrY = ((e.clientY - r.top) / r.height - 0.5) * 2;
    if (isDragging) {
      dragYaw += (e.clientX - lastX) * 0.008;
      dragPitch = Math.max(-0.28, Math.min(0.32, dragPitch + (e.clientY - lastY) * 0.005));
      lastX = e.clientX;
      lastY = e.clientY;
    }
  });
  mount.addEventListener('pointerleave', () => {
    if (!isDragging) {
      ptrX = 0;
      ptrY = 0;
    }
  });

  // --- Offscreen pause via IntersectionObserver ---
  let visible = true;
  const io = new IntersectionObserver(
    (entries) => {
      visible = entries.some((e) => e.isIntersecting);
    },
    { threshold: 0.02 }
  );
  io.observe(root);

  function easeOutBack(x) {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
  }

  // --- Main Animation Loop ---
  let lastT = performance.now() * 0.001;
  let blinkTimer = 2.8;

  function animate() {
    requestAnimationFrame(animate);
    if (!visible) return;

    const now = performance.now() * 0.001;
    const dt = Math.min(0.05, Math.max(0.001, now - lastT));
    lastT = now;

    // 1. Smoothly lerp carrier & satellite colours
    const lerpRate = reducedMotion ? 1 : Math.min(1, dt * 7.5);
    carrierColorCurr.lerp(carrierColorTgt, lerpRate);
    carrierAccentCurr.lerp(carrierAccentTgt, lerpRate);
    satRingCurr.lerp(satRingTgt, lerpRate);

    botBodyMat.color.copy(carrierColorCurr);
    botBodyMat.emissive.copy(carrierColorCurr);
    botAccentEmissiveMat.color.copy(carrierAccentCurr);
    pedRingOuterMat.color.copy(carrierColorCurr);
    pedRingInnerMat.color.copy(carrierAccentCurr);
    carrierKeyLight.color.copy(carrierColorCurr);
    pedestalGlowLight.color.copy(carrierColorCurr);
    backGlowMat.color.copy(carrierColorCurr);
    floorPoolMat.color.copy(carrierColorCurr);
    hoverGlowMat.color.copy(carrierColorCurr);
    antGlowMat.color.copy(carrierAccentCurr);
    satRingMat.color.copy(satRingCurr);
    satRingGlowMat.color.copy(satRingCurr);

    // 2. Bot entrance spring bounce + gentle idle hover & blink
    if (botBounce < 1) {
      botBounce = Math.min(1, botBounce + dt * 2.4);
    }
    const bounceEased = easeOutBack(botBounce);
    const idleBob = reducedMotion ? 0 : Math.sin(now * 2.1) * 0.055;
    botRoot.position.y = -0.82 + idleBob + (1 - bounceEased) * 0.42;
    botRoot.scale.setScalar(0.86 + 0.14 * bounceEased);
    botRoot.rotation.y = reducedMotion ? 0 : (1 - botBounce) * Math.PI * 1.2 + Math.sin(now * 0.85) * 0.08;

    // Subtle head look + arm float
    headGroup.rotation.y = THREE.MathUtils.lerp(headGroup.rotation.y, ptrX * 0.24, Math.min(1, dt * 5));
    headGroup.rotation.x = THREE.MathUtils.lerp(headGroup.rotation.x, ptrY * 0.12, Math.min(1, dt * 5));
    if (!reducedMotion) {
      leftArm.position.y = 0.62 + Math.sin(now * 2.1 + 0.8) * 0.04;
      rightArm.position.y = 0.62 + Math.sin(now * 2.1 + 1.8) * 0.04;
    }

    // Periodic friendly eye blink
    if (!reducedMotion) {
      blinkTimer -= dt;
      let eyeScaleY = 1;
      if (blinkTimer <= 0) {
        const bDur = 0.14;
        if (blinkTimer > -bDur) {
          const p = Math.abs(blinkTimer / bDur + 0.5) * 2;
          eyeScaleY = Math.max(0.12, p);
        } else {
          blinkTimer = 2.6 + Math.random() * 2.4;
        }
      }
      leftEye.scale.y = eyeScaleY;
      rightEye.scale.y = eyeScaleY;
    }

    // 3. Overhead satellite node orbit
    const satAngle = reducedMotion ? 0.65 : now * 0.72;
    satNode.position.set(Math.cos(satAngle) * 1.72, 0, Math.sin(satAngle) * 1.72);
    satNode.rotation.y = -satAngle + Math.PI / 2;

    // 4. Bolt-on modules spring-snap animation
    boltStates.forEach((b, idx) => {
      if (b.active) {
        if (now >= b.startAt) {
          b.prog = Math.min(1, b.prog + (reducedMotion ? 1 : dt * 2.8));
        }
      } else {
        b.prog = Math.max(0, b.prog - (reducedMotion ? 1 : dt * 4.5));
      }

      const vis = b.prog > 0.005;
      b.group.visible = vis;
      if (b.tether) b.tether.visible = vis;

      if (vis) {
        const s = b.active ? easeOutBack(b.prog) : b.prog;
        const clampedS = Math.max(0.001, s);
        b.group.scale.setScalar(clampedS);
        const hover = reducedMotion ? 0 : Math.sin(now * 2.0 + idx * 1.3) * 0.045;
        b.group.position.lerpVectors(b.spawn, b.dock, Math.min(1, Math.max(0, s)));
        if (b.key !== 'emergency') {
          b.group.position.y += hover;
        }
        if (b.tether) {
          b.tether.material.opacity = 0.55 * Math.min(1, b.prog);
        }
      }
    });

    // Individual bolt-on micro-animations
    if (!reducedMotion) {
      boltTexts.rotation.y = 0.28 + Math.sin(now * 1.4) * 0.1;
      boltApps.rotation.y = -0.26 + Math.sin(now * 1.3 + 1.0) * 0.1;
      appsRing.rotation.z = now * 0.9;
      appTiles.forEach((t, i) => {
        t.position.z = Math.sin(now * 2.2 + i * 1.4) * 0.035;
      });
      waveRing1.rotation.z = now * 0.65;
      waveRing2.rotation.z = -now * 0.52;
      const callPulse = 1 + Math.sin(now * 3.4) * 0.035;
      waveRing1.scale.setScalar(callPulse);

      const emPulse = (now * 1.15) % 1;
      emPulseRing.scale.setScalar(0.85 + emPulse * 0.65);
      emPulseRingMat.opacity = (1 - emPulse) * 0.82;
      emDomeMat.emissiveIntensity = 0.75 + Math.sin(now * 4.5) * 0.35;

      motes.rotation.y = now * 0.08;
    }

    // 5. Smooth stage orbit (drag + subtle pointer parallax)
    const targetYaw = dragYaw + ptrX * 0.18;
    const targetPitch = dragPitch + ptrY * 0.07;
    stage.rotation.y = THREE.MathUtils.lerp(stage.rotation.y, targetYaw, Math.min(1, dt * 5));
    stage.rotation.x = THREE.MathUtils.lerp(stage.rotation.x, targetPitch, Math.min(1, dt * 5));

    renderer.render(scene, camera);
  }

  animate();
})();
