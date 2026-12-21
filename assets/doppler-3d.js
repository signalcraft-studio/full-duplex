/* Full Duplex 3D Dark-Studio Doppler Shift Lab (Three.js ESM)
   Real spherical-Earth LEO Doppler physics at 1.9 GHz (Starlink D2C ~340 km,
   AST BlueBird ~520 km; 90° overhead vs 25° low-horizon pass) + animated 3D
   compressed/stretched wavefronts + optional scaled Web Audio synth.
   Caps DPR at 2, pauses offscreen, honours prefers-reduced-motion, degrades cleanly. */
import * as THREE from './vendor/three.module.min.js';

(function initDoppler3D() {
  const root = document.getElementById('dop-3d');
  if (!root) return;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // --- Constants & Presets (all distances km, speeds km/s, frequency Hz) ---
  const RE = 6371.0;
  const MU = 398600.4418;
  const C = 299792.458;
  const RAD = Math.PI / 180;
  const T_MIN = -180;
  const T_MAX = 180;
  const PASS_DURATION_S = 14.0; // real seconds for one full -180s..+180s visual pass

  const PRESETS = {
    starlink: {
      id: 'starlink',
      name: 'Starlink D2C',
      altKm: 340,
      fcGHz: 1.9,
      arcHeight: 2.38,
      arcSpan: 3.05,
      tagline: 'Lower, faster LEO orbit (~340 km) — steeper S-curve & stronger shift',
    },
    ast: {
      id: 'ast',
      name: 'AST BlueBird',
      altKm: 520,
      fcGHz: 1.9,
      arcHeight: 2.86,
      arcSpan: 3.3,
      tagline: 'Higher LEO orbit (~520 km) — slightly wider pass & gentler peak shift',
    },
  };

  // Exact spherical-Earth LEO Doppler physics for arbitrary max elevation
  function computePhysics(tSec, altKm, maxElDeg, fcGHz) {
    const rs = RE + altKm;
    const vOrb = Math.sqrt(MU / rs);
    const wOrb = vOrb / rs;
    const elMaxRad = maxElDeg * RAD;
    // Cross-track central angle psi at closest approach (t = 0)
    const cosArg = Math.max(-1, Math.min(1, (RE * Math.cos(elMaxRad)) / rs));
    const psi = Math.acos(cosArg) - elMaxRad;
    const theta = wOrb * tSec;
    const cosGamma = Math.cos(psi) * Math.cos(theta);
    const rangeKm = Math.sqrt(Math.max(1, RE * RE + rs * rs - 2 * RE * rs * cosGamma));
    const sinEl = Math.max(-1, Math.min(1, (rs * cosGamma - RE) / rangeKm));
    const elDeg = Math.asin(sinEl) / RAD;
    // Range rate dr/dt: negative while approaching (t < 0), positive while receding (t > 0)
    const vLos = (RE * vOrb * Math.cos(psi) * Math.sin(theta)) / rangeKm;
    // Doppler shift: approaching (vLos < 0) => positive (+kHz) blue-shift
    const fcHz = fcGHz * 1e9;
    const dfHz = -(vLos / C) * fcHz;
    return {
      tSec,
      altKm,
      vOrb,
      rangeKm,
      elDeg,
      vLos,
      dfHz,
      dfKhz: dfHz / 1000,
    };
  }

  // Parse optional URL query params for deterministic linking / testing
  const qs = new URLSearchParams(window.location.search);
  const initPreset = qs.get('preset') === 'ast' ? 'ast' : 'starlink';
  const initEl = qs.get('el') === '25' ? 25 : 90;
  const initTParam = parseFloat(qs.get('t'));
  const initPaused = qs.get('paused') === '1' || reducedMotion;

  const state = {
    presetId: initPreset,
    maxElDeg: initEl,
    tSec: Number.isFinite(initTParam) ? Math.max(T_MIN, Math.min(T_MAX, initTParam)) : -112,
    playing: !initPaused,
    soundOn: false,
  };

  // --- DOM references ---
  const mount = root.querySelector('.d3d-canvas-wrap');
  const presetBtns = Array.from(root.querySelectorAll('[data-d3d-preset]'));
  const elBtns = Array.from(root.querySelectorAll('[data-d3d-el]'));
  const btnPlay = root.querySelector('[data-d3d="play"]');
  const btnSound = root.querySelector('[data-d3d="sound"]');
  const scrubber = root.querySelector('[data-d3d="scrubber"]');
  const elTime = root.querySelector('[data-d3d="time"]');

  const elShift = root.querySelector('[data-d3d="shift"]');
  const elBadge = root.querySelector('[data-d3d="badge"]');
  const elFreq = root.querySelector('[data-d3d="freq"]');
  const elSpeed = root.querySelector('[data-d3d="speed"]');
  const elSpeedLbl = root.querySelector('[data-d3d="speed-lbl"]');
  const elElev = root.querySelector('[data-d3d="elev"]');
  const elRange = root.querySelector('[data-d3d="range"]');
  const elAlt = root.querySelector('[data-d3d="alt"]');
  const elPitch = root.querySelector('[data-d3d="pitch"]');
  const elSpecMarker = root.querySelector('[data-d3d="spec-marker"]');
  const elSpecFill = root.querySelector('[data-d3d="spec-fill"]');
  const elPresetNote = root.querySelector('[data-d3d="preset-note"]');
  const curveCanvas = root.querySelector('[data-d3d="curve"]');

  // --- Colour helpers (Electric Cyan -> Crisp Ice White -> Warm Amber-Magenta) ---
  const COL_BLUE = new THREE.Color(0x38bdf8);   // approaching (+kHz)
  const COL_BLUE_HI = new THREE.Color(0x7dd3fc);
  const COL_ZERO = new THREE.Color(0xe0f2fe);   // overhead (0 kHz)
  const COL_AMBER = new THREE.Color(0xf59e0b);  // receding start
  const COL_MAGENTA = new THREE.Color(0xec4899);// deep receding (-kHz)
  const tmpColor = new THREE.Color();
  const tmpAccent = new THREE.Color();

  function dopplerColor(normShift, target) {
    // normShift in [-1, +1]: +1 = strong blue-shift, 0 = zero shift, -1 = strong red-shift
    const n = Math.max(-1, Math.min(1, normShift));
    if (n >= 0) {
      const k = Math.pow(n, 0.72);
      target.copy(COL_ZERO).lerp(COL_BLUE, k);
    } else {
      const k = Math.pow(-n, 0.72);
      if (k < 0.55) {
        target.copy(COL_ZERO).lerp(COL_AMBER, k / 0.55);
      } else {
        target.copy(COL_AMBER).lerp(COL_MAGENTA, (k - 0.55) / 0.45);
      }
    }
    return target;
  }

  function dopplerCssColor(normShift) {
    dopplerColor(normShift, tmpColor);
    return '#' + tmpColor.getHexString();
  }

  function formatT(sec) {
    const r = Math.round(sec);
    if (r === 0) return 'TCA 00:00';
    const sign = r < 0 ? '−' : '+';
    const a = Math.abs(r);
    const m = Math.floor(a / 60);
    const s = a % 60;
    return 'T' + sign + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  // --- Web Audio API Doppler Synth (muted until user clicks Sound On) ---
  let audioCtx = null;
  let oscMain = null;
  let oscHarm = null;
  let gainMaster = null;

  function scaledAudioHz(dfKhz) {
    // Map -50..+50 kHz proportionally around 560 Hz so approach sounds noticeably higher & recede lower
    return Math.max(240, Math.min(960, 560 + dfKhz * 6.2));
  }

  function ensureAudio() {
    if (audioCtx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      audioCtx = new AC();
      const filter = audioCtx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1800;

      gainMaster = audioCtx.createGain();
      gainMaster.gain.value = 0.0001;

      oscMain = audioCtx.createOscillator();
      oscMain.type = 'sine';
      oscMain.frequency.value = 560;

      oscHarm = audioCtx.createOscillator();
      oscHarm.type = 'triangle';
      oscHarm.frequency.value = 1120;
      const harmGain = audioCtx.createGain();
      harmGain.gain.value = 0.14;

      oscMain.connect(filter);
      oscHarm.connect(harmGain);
      harmGain.connect(filter);
      filter.connect(gainMaster);
      gainMaster.connect(audioCtx.destination);

      oscMain.start();
      oscHarm.start();
      return true;
    } catch (e) {
      return false;
    }
  }

  function updateAudio(phys) {
    if (!audioCtx || !gainMaster || !oscMain || !oscHarm) return;
    const now = audioCtx.currentTime;
    if (!state.soundOn) {
      gainMaster.gain.setTargetAtTime(0.0001, now, 0.04);
      return;
    }
    const hz = scaledAudioHz(phys.dfKhz);
    // Gentle volume swell near closest approach
    const prox = Math.max(0.45, Math.min(1.0, 1.0 - Math.abs(phys.tSec) / 260));
    const targetGain = (state.playing ? 0.11 : 0.075) * prox;
    oscMain.frequency.setTargetAtTime(hz, now, 0.035);
    oscHarm.frequency.setTargetAtTime(hz * 2.0, now, 0.035);
    gainMaster.gain.setTargetAtTime(targetGain, now, 0.05);
  }

  // --- Mini S-Curve Canvas Renderer ---
  function drawCurve(phys) {
    if (!curveCanvas) return;
    const rect = curveCanvas.getBoundingClientRect();
    const w = Math.max(120, rect.width || 300);
    const h = Math.max(76, rect.height || 104);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    if (curveCanvas.width !== pw || curveCanvas.height !== ph) {
      curveCanvas.width = pw;
      curveCanvas.height = ph;
    }
    const ctx = curveCanvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const preset = PRESETS[state.presetId];
    const padL = 34;
    const padR = 10;
    const padT = 10;
    const padB = 18;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const maxK = 50; // ±50 kHz scale

    const xOf = (t) => padL + ((t - T_MIN) / (T_MAX - T_MIN)) * plotW;
    const yOf = (khz) => padT + ((maxK - khz) / (2 * maxK)) * plotH;

    // Grid lines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    [-40, 0, 40].forEach((k) => {
      const y = yOf(k);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(w - padR, y);
      ctx.stroke();
    });

    // TCA vertical line
    const x0 = xOf(0);
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.22)';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(x0, padT);
    ctx.lineTo(x0, h - padB);
    ctx.stroke();
    ctx.setLineDash([]);

    // Axis labels
    ctx.fillStyle = 'rgba(148, 163, 184, 0.78)';
    ctx.font = '500 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText('+40', padL - 5, yOf(40));
    ctx.fillText('0', padL - 5, yOf(0));
    ctx.fillText('−40', padL - 5, yOf(-40));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('−3m', xOf(-180) + 8, h - padB + 4);
    ctx.fillText('TCA', x0, h - padB + 4);
    ctx.fillText('+3m', xOf(180) - 8, h - padB + 4);

    // Faint reference curve for the OTHER elevation mode so flattening is immediately visible
    const otherEl = state.maxElDeg === 90 ? 25 : 90;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
    ctx.lineWidth = 1.25;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    for (let i = 0; i <= 72; i++) {
      const t = T_MIN + (i / 72) * (T_MAX - T_MIN);
      const p = computePhysics(t, preset.altKm, otherEl, preset.fcGHz);
      const x = xOf(t);
      const y = yOf(p.dfKhz);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // Active S-curve with cyan -> white -> amber-magenta gradient
    const grad = ctx.createLinearGradient(padL, 0, w - padR, 0);
    grad.addColorStop(0.0, '#38bdf8');
    grad.addColorStop(0.42, '#7dd3fc');
    grad.addColorStop(0.5, '#e0f2fe');
    grad.addColorStop(0.68, '#f59e0b');
    grad.addColorStop(1.0, '#ec4899');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (let i = 0; i <= 90; i++) {
      const t = T_MIN + (i / 90) * (T_MAX - T_MIN);
      const p = computePhysics(t, preset.altKm, state.maxElDeg, preset.fcGHz);
      const x = xOf(t);
      const y = yOf(p.dfKhz);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Live marker dot
    const mx = xOf(phys.tSec);
    const my = yOf(phys.dfKhz);
    const norm = Math.max(-1, Math.min(1, phys.dfKhz / 45));
    const colHex = dopplerCssColor(norm);

    ctx.fillStyle = colHex;
    ctx.globalAlpha = 0.28;
    ctx.beginPath();
    ctx.arc(mx, my, 8.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = 1;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(mx, my, 3.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = colHex;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // --- HUD Update ---
  function updateUI(phys) {
    const preset = PRESETS[state.presetId];
    const norm = Math.max(-1, Math.min(1, phys.dfKhz / 45));
    const colHex = dopplerCssColor(norm);
    root.style.setProperty('--d3d-col', colHex);

    const k = phys.dfKhz;
    const isNearZero = Math.abs(k) < 1.2;
    const signStr = isNearZero ? '' : k > 0 ? '+' : '−';
    const shiftStr = signStr + Math.abs(k).toFixed(1) + ' kHz';

    if (elShift) {
      elShift.textContent = shiftStr;
      elShift.classList.toggle('is-up', !isNearZero && k > 0);
      elShift.classList.toggle('is-zero', isNearZero);
      elShift.classList.toggle('is-down', !isNearZero && k < 0);
    }

    if (elBadge) {
      if (isNearZero) {
        elBadge.textContent = 'Closest approach · Zero shift';
        elBadge.className = 'd3d-badge is-zero';
      } else if (k > 0) {
        elBadge.textContent = 'Blue-shifted · Approaching';
        elBadge.className = 'd3d-badge is-up';
      } else {
        elBadge.textContent = 'Red-shifted · Receding';
        elBadge.className = 'd3d-badge is-down';
      }
    }

    if (elFreq) {
      const rxGHz = (preset.fcGHz + phys.dfHz / 1e9).toFixed(6);
      elFreq.textContent = rxGHz + ' GHz';
    }

    if (elSpeed) {
      elSpeed.textContent = Math.abs(phys.vLos).toFixed(2) + ' km/s';
    }
    if (elSpeedLbl) {
      elSpeedLbl.textContent = isNearZero
        ? 'Radial speed (zero at TCA)'
        : phys.vLos < 0
        ? 'Closing speed'
        : 'Receding speed';
    }
    if (elElev) elElev.textContent = Math.max(0, phys.elDeg).toFixed(1) + '°';
    if (elRange) elRange.textContent = Math.round(phys.rangeKm).toLocaleString('en-GB') + ' km';
    if (elAlt) elAlt.textContent = preset.altKm + ' km';
    if (elPitch) elPitch.textContent = Math.round(scaledAudioHz(phys.dfKhz)) + ' Hz';
    if (elTime) elTime.textContent = formatT(phys.tSec);
    if (scrubber && document.activeElement !== scrubber) {
      scrubber.value = String(Math.round(phys.tSec));
    }
    if (elPresetNote) elPresetNote.textContent = preset.tagline;

    // Spectrum bar: -50 kHz (0%) -> 0 kHz (50%) -> +50 kHz (100%)
    const pct = Math.max(2, Math.min(98, 50 + (k / 50) * 48));
    if (elSpecMarker) {
      elSpecMarker.style.left = pct.toFixed(2) + '%';
    }
    if (elSpecFill) {
      if (pct >= 50) {
        elSpecFill.style.left = '50%';
        elSpecFill.style.width = (pct - 50).toFixed(2) + '%';
      } else {
        elSpecFill.style.left = pct.toFixed(2) + '%';
        elSpecFill.style.width = (50 - pct).toFixed(2) + '%';
      }
    }

    drawCurve(phys);
    updateAudio(phys);
  }

  function syncControlStates() {
    presetBtns.forEach((b) => {
      const on = b.getAttribute('data-d3d-preset') === state.presetId;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    elBtns.forEach((b) => {
      const on = Number(b.getAttribute('data-d3d-el')) === state.maxElDeg;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    if (btnPlay) {
      btnPlay.textContent = state.playing ? '❚❚ Pause pass' : '▶ Play pass';
      btnPlay.setAttribute('aria-pressed', state.playing ? 'true' : 'false');
    }
    if (btnSound) {
      btnSound.textContent = state.soundOn ? '🔊 Sound On' : '🔇 Sound Off';
      btnSound.classList.toggle('is-on', state.soundOn);
      btnSound.setAttribute('aria-pressed', state.soundOn ? 'true' : 'false');
    }
  }

  // --- Hook up UI controls (works even if WebGL falls back) ---
  let onGeometryChange3D = null;

  presetBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-d3d-preset');
      if (!PRESETS[id]) return;
      state.presetId = id;
      syncControlStates();
      if (onGeometryChange3D) onGeometryChange3D();
      updateUI(computePhysics(state.tSec, PRESETS[state.presetId].altKm, state.maxElDeg, PRESETS[state.presetId].fcGHz));
    });
  });

  elBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const el = Number(btn.getAttribute('data-d3d-el'));
      if (el !== 90 && el !== 25) return;
      state.maxElDeg = el;
      syncControlStates();
      if (onGeometryChange3D) onGeometryChange3D();
      updateUI(computePhysics(state.tSec, PRESETS[state.presetId].altKm, state.maxElDeg, PRESETS[state.presetId].fcGHz));
    });
  });

  if (btnPlay) {
    btnPlay.addEventListener('click', () => {
      state.playing = !state.playing;
      syncControlStates();
    });
  }

  if (btnSound) {
    btnSound.addEventListener('click', () => {
      if (!state.soundOn) {
        if (ensureAudio()) {
          if (audioCtx && audioCtx.state === 'suspended') {
            audioCtx.resume().catch(() => {});
          }
          state.soundOn = true;
        }
      } else {
        state.soundOn = false;
      }
      syncControlStates();
      const p = PRESETS[state.presetId];
      updateAudio(computePhysics(state.tSec, p.altKm, state.maxElDeg, p.fcGHz));
    });
  }

  if (scrubber) {
    scrubber.addEventListener('input', () => {
      state.tSec = Math.max(T_MIN, Math.min(T_MAX, parseFloat(scrubber.value) || 0));
      state.playing = false;
      syncControlStates();
      const p = PRESETS[state.presetId];
      updateUI(computePhysics(state.tSec, p.altKm, state.maxElDeg, p.fcGHz));
    });
  }

  // Expose tiny deterministic API for verification / keyboard shortcuts
  window.__doppler3d = {
    setState(opts) {
      if (opts.preset && PRESETS[opts.preset]) state.presetId = opts.preset;
      if (opts.el === 90 || opts.el === 25) state.maxElDeg = opts.el;
      if (typeof opts.t === 'number') state.tSec = Math.max(T_MIN, Math.min(T_MAX, opts.t));
      if (typeof opts.playing === 'boolean') state.playing = opts.playing;
      syncControlStates();
      if (onGeometryChange3D) onGeometryChange3D();
      const p = PRESETS[state.presetId];
      updateUI(computePhysics(state.tSec, p.altKm, state.maxElDeg, p.fcGHz));
    },
    getState() {
      const p = PRESETS[state.presetId];
      return {
        ...state,
        physics: computePhysics(state.tSec, p.altKm, state.maxElDeg, p.fcGHz),
      };
    },
  };

  syncControlStates();
  updateUI(computePhysics(state.tSec, PRESETS[state.presetId].altKm, state.maxElDeg, PRESETS[state.presetId].fcGHz));

  if (!mount) return;

  // --- WebGL / Three.js Dark Studio Stage ---
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
  } catch (err) {
    root.classList.add('d3d-fallback');
    return;
  }
  if (!renderer.getContext()) {
    root.classList.add('d3d-fallback');
    return;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.24;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.className = 'd3d-canvas';
  renderer.domElement.setAttribute('aria-hidden', 'true');
  mount.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x040711, 0.042);

  const camera = new THREE.PerspectiveCamera(36, 4 / 3, 0.1, 90);

  // --- Procedural Studio Light-Box Environment ---
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x060b16);
  const envGeo = new THREE.PlaneGeometry(1, 1);
  const addLightCard = (col, inten, pos, scale, rot) => {
    const m = new THREE.MeshBasicMaterial({
      color: new THREE.Color(col).multiplyScalar(inten),
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(envGeo, m);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.scale.set(scale[0], scale[1], 1);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    envScene.add(mesh);
  };
  addLightCard(0xffffff, 2.8, [0, 6.5, 2], [10, 3.6], [Math.PI / 2, 0, 0]);
  addLightCard(0x38bdf8, 2.3, [-6.5, 2.8, 3], [5, 6], [0, Math.PI / 2.4, 0]);
  addLightCard(0xec4899, 1.9, [6.5, 2.4, 2.2], [5, 5], [0, -Math.PI / 2.4, 0]);
  addLightCard(0x7dd3fc, 1.4, [0, 1.8, -6.5], [9, 3], [0, 0, 0]);
  const envRT = pmrem.fromScene(envScene, 0.04);
  scene.environment = envRT.texture;
  pmrem.dispose();

  // --- Procedural Canvas Textures ---
  function makeGlowTexture(innerRgba, midRgba, size = 128) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0.0, innerRgba);
    g.addColorStop(0.28, midRgba);
    g.addColorStop(0.66, 'rgba(0,0,0,0.06)');
    g.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  const texSoftGlow = makeGlowTexture('rgba(255,255,255,1)', 'rgba(186,230,253,0.58)');

  function makePedestalTexture(size = 512) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    const cx = size / 2;
    const cy = size / 2;
    const bg = ctx.createRadialGradient(cx, cy, size * 0.04, cx, cy, size * 0.5);
    bg.addColorStop(0, '#16223b');
    bg.addColorStop(0.48, '#0b1222');
    bg.addColorStop(0.84, '#070b15');
    bg.addColorStop(1, '#04070e');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
    ctx.lineWidth = 1.5;
    [0.16, 0.28, 0.39, 0.465].forEach((r) => {
      ctx.beginPath();
      ctx.arc(cx, cy, size * r, 0, Math.PI * 2);
      ctx.stroke();
    });

    // Subtle azimuth compass crosshairs
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - size * 0.45, cy);
    ctx.lineTo(cx + size * 0.45, cy);
    ctx.moveTo(cx, cy - size * 0.45);
    ctx.lineTo(cx, cy + size * 0.45);
    ctx.stroke();

    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const r1 = size * (i % 4 === 0 ? 0.415 : 0.435);
      const r2 = size * 0.462;
      ctx.strokeStyle = i % 4 === 0 ? 'rgba(186, 230, 253, 0.36)' : 'rgba(148, 163, 184, 0.14)';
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

  function makeSolarTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 256, 128);
    g.addColorStop(0, '#0f2557');
    g.addColorStop(0.5, '#1d4ed8');
    g.addColorStop(1, '#0c1e4a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 128);

    ctx.strokeStyle = 'rgba(147, 197, 253, 0.42)';
    ctx.lineWidth = 2;
    for (let x = 0; x <= 256; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 128);
      ctx.stroke();
    }
    for (let y = 0; y <= 128; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function makePhoneScreenTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 512;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0, '#09152b');
    g.addColorStop(0.5, '#0c2344');
    g.addColorStop(1, '#060d1c');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 512);

    // Signal arcs
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 6;
    [42, 70, 98].forEach((r, idx) => {
      ctx.globalAlpha = 0.9 - idx * 0.22;
      ctx.beginPath();
      ctx.arc(128, 250, r, -Math.PI * 0.78, -Math.PI * 0.22);
      ctx.stroke();
    });
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#e0f2fe';
    ctx.beginPath();
    ctx.arc(128, 256, 11, 0, Math.PI * 2);
    ctx.fill();

    // Waveform bars at bottom
    const heights = [22, 42, 64, 48, 76, 52, 34, 58, 40, 24];
    heights.forEach((bh, i) => {
      ctx.fillStyle = i < 5 ? '#38bdf8' : '#7dd3fc';
      ctx.fillRect(36 + i * 19, 390 - bh, 11, bh);
    });

    ctx.fillStyle = '#bae6fd';
    ctx.font = 'bold 20px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('1.9 GHz D2C', 128, 92);
    ctx.fillStyle = 'rgba(186,230,253,0.7)';
    ctx.font = '600 15px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText('DOPPLER LOCK', 128, 444);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  // --- Lights ---
  const hemi = new THREE.HemisphereLight(0xd8ecff, 0x0a1022, 0.9);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xf8fbff, 1.85);
  keyLight.position.set(3.8, 6.8, 5.2);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x7dd3fc, 1.15);
  rimLight.position.set(-4.8, 3.8, -3.5);
  scene.add(rimLight);

  const dopplerColorCurr = new THREE.Color(0x38bdf8);
  const dopplerColorTgt = new THREE.Color(0x38bdf8);

  const stageKeyLight = new THREE.PointLight(0x38bdf8, 4.0, 14, 1.5);
  stageKeyLight.position.set(0, 1.6, 2.2);
  scene.add(stageKeyLight);

  const pedestalGlowLight = new THREE.PointLight(0x38bdf8, 3.4, 9, 1.6);
  pedestalGlowLight.position.set(0, -0.55, 0.5);
  scene.add(pedestalGlowLight);

  // --- Root Stage Group ---
  const stage = new THREE.Group();
  stage.position.set(0, 0.04, 0);
  scene.add(stage);

  // --- Curved Dark Vertical Slatted Studio Backdrop (matching hero-3d & compare-3d) ---
  const backdropGroup = new THREE.Group();
  const slatGeo = new THREE.BoxGeometry(0.11, 6.0, 0.08);
  const slatMat = new THREE.MeshStandardMaterial({
    color: 0x0b1220,
    metalness: 0.58,
    roughness: 0.34,
  });
  const slatCount = 31;
  for (let i = 0; i < slatCount; i++) {
    const t = i / (slatCount - 1) - 0.5;
    const angle = t * 1.55;
    const r = 5.8;
    const slat = new THREE.Mesh(slatGeo, slatMat);
    slat.position.set(Math.sin(angle) * r, 1.1, -Math.cos(angle) * r + 1.55);
    slat.rotation.y = -angle;
    backdropGroup.add(slat);
  }
  stage.add(backdropGroup);

  // Dynamic Doppler-tinted soft studio glow behind stage
  const backGlowMat = new THREE.SpriteMaterial({
    map: texSoftGlow,
    color: dopplerColorCurr.clone(),
    transparent: true,
    opacity: 0.36,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const backGlow = new THREE.Sprite(backGlowMat);
  backGlow.position.set(0, 1.15, -2.5);
  backGlow.scale.set(7.4, 5.6, 1);
  stage.add(backGlow);

  // --- Glossy Circular Obsidian Pedestal ---
  const pedGroup = new THREE.Group();
  pedGroup.position.set(0, -1.16, 0);
  stage.add(pedGroup);

  const pedTopMat = new THREE.MeshStandardMaterial({
    map: makePedestalTexture(512),
    metalness: 0.65,
    roughness: 0.2,
  });
  const pedSideMat = new THREE.MeshStandardMaterial({
    color: 0x090f1d,
    metalness: 0.74,
    roughness: 0.26,
  });
  const pedCyl = new THREE.Mesh(
    new THREE.CylinderGeometry(2.25, 2.5, 0.28, 64),
    [pedSideMat, pedTopMat, pedSideMat]
  );
  pedGroup.add(pedCyl);

  const pedRingOuterMat = new THREE.MeshBasicMaterial({
    color: dopplerColorCurr.clone(),
    transparent: true,
    opacity: 0.94,
  });
  const pedRingOuter = new THREE.Mesh(new THREE.TorusGeometry(2.27, 0.026, 12, 96), pedRingOuterMat);
  pedRingOuter.rotation.x = Math.PI / 2;
  pedRingOuter.position.y = 0.145;
  pedGroup.add(pedRingOuter);

  const pedRingInnerMat = new THREE.MeshBasicMaterial({
    color: dopplerColorCurr.clone(),
    transparent: true,
    opacity: 0.56,
  });
  const pedRingInner = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.014, 10, 72), pedRingInnerMat);
  pedRingInner.rotation.x = Math.PI / 2;
  pedRingInner.position.y = 0.146;
  pedGroup.add(pedRingInner);

  // --- Glowing 3D Phone / Ground Node at center of pedestal ---
  const phoneGroup = new THREE.Group();
  const PHONE_TOP_Y = -0.66;
  phoneGroup.position.set(0, -1.01, 0);
  stage.add(phoneGroup);

  // Minimal dark dock puck
  const dock = new THREE.Mesh(
    new THREE.CylinderGeometry(0.36, 0.42, 0.07, 36),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.7, roughness: 0.25 })
  );
  dock.position.y = 0.035;
  phoneGroup.add(dock);

  // Sleek tilted smartphone chassis
  const phoneTilt = new THREE.Group();
  phoneTilt.position.set(0, 0.42, 0);
  phoneTilt.rotation.x = -0.22;
  phoneGroup.add(phoneTilt);

  const phoneBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.36, 0.72, 0.045),
    new THREE.MeshPhysicalMaterial({
      color: 0x111827,
      metalness: 0.78,
      roughness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    })
  );
  phoneTilt.add(phoneBody);

  // Metallic rim frame
  const phoneFrame = new THREE.Mesh(
    new THREE.BoxGeometry(0.378, 0.736, 0.034),
    new THREE.MeshStandardMaterial({
      color: 0x475569,
      metalness: 0.9,
      roughness: 0.2,
    })
  );
  phoneTilt.add(phoneFrame);

  // Glowing OLED screen
  const phoneScreenMat = new THREE.MeshBasicMaterial({
    map: makePhoneScreenTexture(),
  });
  const phoneScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.325, 0.675), phoneScreenMat);
  phoneScreen.position.z = 0.025;
  phoneTilt.add(phoneScreen);

  // Phone top receiver node glow sprite
  const phoneNodeGlowMat = new THREE.SpriteMaterial({
    map: texSoftGlow,
    color: dopplerColorCurr.clone(),
    transparent: true,
    opacity: 0.75,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const phoneNodeGlow = new THREE.Sprite(phoneNodeGlowMat);
  phoneNodeGlow.position.set(0, 0.4, 0.04);
  phoneNodeGlow.scale.set(0.62, 0.62, 1);
  phoneTilt.add(phoneNodeGlow);

  // Expanding receiver pulse ring on pedestal around phone
  const rxPulseMat = new THREE.MeshBasicMaterial({
    color: dopplerColorCurr.clone(),
    transparent: true,
    opacity: 0.7,
  });
  const rxPulseRing = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.014, 10, 64), rxPulseMat);
  rxPulseRing.rotation.x = Math.PI / 2;
  rxPulseRing.position.y = 0.04;
  phoneGroup.add(rxPulseRing);

  const phoneTargetPos = new THREE.Vector3(0, PHONE_TOP_Y, 0);

  // --- Tilted Neon Orbital Arc ---
  const arcGroup = new THREE.Group();
  stage.add(arcGroup);

  let orbitalCurve = null;
  let arcTubeMesh = null;
  let arcHaloMesh = null;
  const arcCoreMat = new THREE.MeshBasicMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0.85,
  });
  const arcHaloMat = new THREE.MeshBasicMaterial({
    color: dopplerColorCurr.clone(),
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  function buildOrbitalArc() {
    if (arcTubeMesh) {
      arcGroup.remove(arcTubeMesh);
      arcTubeMesh.geometry.dispose();
    }
    if (arcHaloMesh) {
      arcGroup.remove(arcHaloMesh);
      arcHaloMesh.geometry.dispose();
    }
    const preset = PRESETS[state.presetId];
    const isLow = state.maxElDeg === 25;
    const spanX = preset.arcSpan;
    const baseY = -0.32;
    const apexY = isLow ? preset.arcHeight * 0.62 : preset.arcHeight;
    const tiltZ = isLow ? -1.68 : 0.0;

    const pts = [];
    const segs = 40;
    for (let i = 0; i <= segs; i++) {
      const u = i / segs; // 0..1
      const ang = (u - 0.5) * Math.PI * 0.88; // -0.44pi..+0.44pi
      const x = Math.sin(ang) * spanX;
      const arch = Math.cos(ang); // 0.18..1.0
      const y = baseY + Math.pow(arch, 0.82) * (apexY - baseY);
      const z = tiltZ * Math.pow(arch, 0.55) - 0.12;
      pts.push(new THREE.Vector3(x, y, z));
    }
    orbitalCurve = new THREE.CatmullRomCurve3(pts);

    arcTubeMesh = new THREE.Mesh(new THREE.TubeGeometry(orbitalCurve, 84, 0.016, 10, false), arcCoreMat);
    arcHaloMesh = new THREE.Mesh(new THREE.TubeGeometry(orbitalCurve, 84, 0.055, 10, false), arcHaloMat);
    arcGroup.add(arcTubeMesh, arcHaloMesh);
  }

  buildOrbitalArc();
  onGeometryChange3D = buildOrbitalArc;

  // --- Detailed Glossy 3D Satellite ---
  const satGroup = new THREE.Group();
  stage.add(satGroup);

  // Metallic central bus
  const satBus = new THREE.Mesh(
    new THREE.BoxGeometry(0.36, 0.22, 0.28),
    new THREE.MeshPhysicalMaterial({
      color: 0xdbeafe,
      metalness: 0.85,
      roughness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.1,
    })
  );
  satGroup.add(satBus);

  // Gold thermal foil belly & nadir phased-array direct-to-cell antenna panel (faces +Z for lookAt)
  const satArray = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.34, 0.045),
    new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0x78350f,
      emissiveIntensity: 0.35,
      metalness: 0.82,
      roughness: 0.25,
    })
  );
  satArray.position.set(0, 0, 0.16);
  satGroup.add(satArray);

  // Twin glowing solar wings
  const solarMat = new THREE.MeshPhysicalMaterial({
    map: makeSolarTexture(),
    emissive: 0x1d4ed8,
    emissiveIntensity: 0.42,
    metalness: 0.45,
    roughness: 0.22,
    clearcoat: 0.8,
  });
  const wingGeo = new THREE.BoxGeometry(0.86, 0.26, 0.022);
  const wingL = new THREE.Mesh(wingGeo, solarMat);
  wingL.position.set(-0.68, 0, -0.02);
  const wingR = new THREE.Mesh(wingGeo, solarMat);
  wingR.position.set(0.68, 0, -0.02);
  satGroup.add(wingL, wingR);

  // Thin metallic wing struts
  const strutMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.9, roughness: 0.25 });
  const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.65, 10), strutMat);
  strut.rotation.z = Math.PI / 2;
  satGroup.add(strut);

  // Satellite navigation / RF transmitter beacon glow
  const satGlowMat = new THREE.SpriteMaterial({
    map: texSoftGlow,
    color: dopplerColorCurr.clone(),
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const satGlow = new THREE.Sprite(satGlowMat);
  satGlow.position.set(0, 0, 0.22);
  satGlow.scale.set(0.85, 0.85, 1);
  satGroup.add(satGlow);

  // --- Line-of-Sight RF Beam + Live 3D Doppler Wavefronts ---
  const beamMat = new THREE.MeshBasicMaterial({
    color: dopplerColorCurr.clone(),
    transparent: true,
    opacity: 0.16,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  // Unit-length cylinder along +Y, scaled dynamically between sat & phone
  const beamGeo = new THREE.CylinderGeometry(0.032, 0.11, 1.0, 20, 1, true);
  const beamMesh = new THREE.Mesh(beamGeo, beamMat);
  stage.add(beamMesh);

  // Pool of 18 luminous 3D torus wavefront rings + outer soft halos
  const MAX_WAVES = 18;
  const wavePool = [];
  const waveCoreGeo = new THREE.TorusGeometry(0.24, 0.022, 12, 48);
  const waveHaloGeo = new THREE.TorusGeometry(0.24, 0.058, 10, 36);
  for (let i = 0; i < MAX_WAVES; i++) {
    const coreMat = new THREE.MeshBasicMaterial({
      color: dopplerColorCurr.clone(),
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const haloMat = new THREE.MeshBasicMaterial({
      color: dopplerColorCurr.clone(),
      transparent: true,
      opacity: 0.25,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const g = new THREE.Group();
    g.add(new THREE.Mesh(waveCoreGeo, coreMat));
    g.add(new THREE.Mesh(waveHaloGeo, haloMat));
    stage.add(g);
    wavePool.push({ group: g, coreMat, haloMat });
  }

  // --- Camera & Drag-to-Orbit Controls ---
  let userYaw = 0.0;
  let userPitch = 0.18;
  let targetYaw = 0.0;
  let targetPitch = 0.18;
  let ptrX = 0;
  let ptrY = 0;
  let isDragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragBaseYaw = 0;
  let dragBasePitch = 0;

  const canvasEl = renderer.domElement;
  canvasEl.addEventListener('pointerdown', (e) => {
    isDragging = true;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    dragBaseYaw = targetYaw;
    dragBasePitch = targetPitch;
    canvasEl.setPointerCapture?.(e.pointerId);
    canvasEl.classList.add('is-dragging');
  });

  window.addEventListener('pointermove', (e) => {
    const r = mount.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      ptrX = ((e.clientX - r.left) / r.width - 0.5) * 2;
      ptrY = ((e.clientY - r.top) / r.height - 0.5) * 2;
    }
    if (!isDragging) return;
    const dx = e.clientX - dragStartX;
    const dy = e.clientY - dragStartY;
    targetYaw = Math.max(-1.25, Math.min(1.25, dragBaseYaw - dx * 0.0068));
    targetPitch = Math.max(-0.18, Math.min(0.68, dragBasePitch + dy * 0.0052));
  });

  window.addEventListener('pointerup', () => {
    if (!isDragging) return;
    isDragging = false;
    canvasEl.classList.remove('is-dragging');
  });

  canvasEl.addEventListener('dblclick', () => {
    targetYaw = 0.0;
    targetPitch = 0.18;
  });

  // --- Resize Handling ---
  function resize() {
    const w = mount.clientWidth || 640;
    const h = mount.clientHeight || 460;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    const p = PRESETS[state.presetId];
    drawCurve(computePhysics(state.tSec, p.altKm, state.maxElDeg, p.fcGHz));
  }
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(mount);

  // --- IntersectionObserver Offscreen Pause ---
  let isVisible = true;
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      (entries) => {
        isVisible = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.02 }
    );
    io.observe(root);
  }

  // --- Animation Loop ---
  const satPos = new THREE.Vector3();
  const beamMid = new THREE.Vector3();
  const beamDir = new THREE.Vector3();
  const upVec = new THREE.Vector3(0, 1, 0);
  const quat = new THREE.Quaternion();
  const ringPos = new THREE.Vector3();

  let lastTs = performance.now();
  let wavePhase = 0;

  function renderFrame(now) {
    requestAnimationFrame(renderFrame);
    if (!isVisible) {
      lastTs = now;
      return;
    }
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
    lastTs = now;

    // Advance orbital pass when playing
    if (state.playing) {
      state.tSec += ((T_MAX - T_MIN) / PASS_DURATION_S) * dt;
      if (state.tSec > T_MAX) {
        state.tSec = T_MIN;
      }
    }

    const preset = PRESETS[state.presetId];
    const phys = computePhysics(state.tSec, preset.altKm, state.maxElDeg, preset.fcGHz);
    updateUI(phys);

    const normShift = Math.max(-1, Math.min(1, phys.dfKhz / 45));
    dopplerColor(normShift, dopplerColorTgt);
    dopplerColorCurr.lerp(dopplerColorTgt, Math.min(1, dt * 10));

    // Update dynamic studio lighting & pedestal rim colours
    stageKeyLight.color.copy(dopplerColorCurr);
    pedestalGlowLight.color.copy(dopplerColorCurr);
    pedRingOuterMat.color.copy(dopplerColorCurr);
    pedRingInnerMat.color.copy(dopplerColorCurr);
    backGlowMat.color.copy(dopplerColorCurr);
    phoneNodeGlowMat.color.copy(dopplerColorCurr);
    rxPulseMat.color.copy(dopplerColorCurr);
    arcHaloMat.color.copy(dopplerColorCurr);
    satGlowMat.color.copy(dopplerColorCurr);
    beamMat.color.copy(dopplerColorCurr);

    // Position satellite along orbital arc
    const u = Math.max(0, Math.min(1, (state.tSec - T_MIN) / (T_MAX - T_MIN)));
    orbitalCurve.getPointAt(u, satPos);
    satGroup.position.copy(satPos);
    satGroup.lookAt(phoneTargetPos);

    // Update line-of-sight RF beam between satellite and phone
    beamDir.subVectors(phoneTargetPos, satPos);
    const beamLen = Math.max(0.2, beamDir.length());
    beamMid.addVectors(satPos, phoneTargetPos).multiplyScalar(0.5);
    beamMesh.position.copy(beamMid);
    beamMesh.scale.set(1, beamLen, 1);
    quat.setFromUnitVectors(upVec, beamDir.clone().normalize());
    beamMesh.quaternion.copy(quat);

    // Advance wavefront phase (slightly faster on blue-shift, slower on red-shift)
    const speedFactor = 1.15 + normShift * 0.42;
    wavePhase = (wavePhase + dt * speedFactor) % 1.0;

    // Modulate active wavefront density:
    // Approaching (+1): 16 tightly compressed cyan rings
    // Overhead (0): 10 neutral ice-white rings
    // Receding (-1): 5 widely stretched amber-magenta rings
    const activeCount = Math.round(10.5 + normShift * 5.8);
    const clampedCount = Math.max(4, Math.min(MAX_WAVES, activeCount));

    for (let i = 0; i < MAX_WAVES; i++) {
      const w = wavePool[i];
      if (i >= clampedCount) {
        w.group.visible = false;
        continue;
      }
      w.group.visible = true;
      const frac = (i + wavePhase) / clampedCount; // 0 at satellite -> 1 at phone
      ringPos.lerpVectors(satPos, phoneTargetPos, frac);
      w.group.position.copy(ringPos);
      w.group.lookAt(phoneTargetPos);

      // Gentle cone expansion from satellite down toward phone
      const s = 0.48 + frac * 1.18;
      w.group.scale.set(s, s, 1);

      // Smooth fade at emitter & receiver ends
      const env = Math.sin(frac * Math.PI);
      const bright = Math.pow(env, 0.55);
      w.coreMat.color.copy(dopplerColorCurr);
      w.haloMat.color.copy(dopplerColorCurr);
      w.coreMat.opacity = 0.92 * bright;
      w.haloMat.opacity = 0.34 * bright;
    }

    // Animate phone receiver pulse ring on pedestal
    const rxT = (now * 0.0012) % 1.0;
    const rxScale = 0.75 + rxT * 1.75;
    rxPulseRing.scale.set(rxScale, rxScale, 1);
    rxPulseMat.opacity = (1 - rxT) * 0.65;

    // Smooth camera orbit + subtle pointer parallax
    userYaw += (targetYaw - userYaw) * Math.min(1, dt * 8);
    userPitch += (targetPitch - userPitch) * Math.min(1, dt * 8);

    const idleYaw = isDragging ? 0 : ptrX * 0.08;
    const idlePitch = isDragging ? 0 : -ptrY * 0.04;
    const yaw = userYaw + idleYaw;
    const pitch = userPitch + idlePitch;
    const camR = 7.75;

    camera.position.set(
      Math.sin(yaw) * Math.cos(pitch) * camR,
      0.55 + Math.sin(pitch) * camR * 0.85,
      Math.cos(yaw) * Math.cos(pitch) * camR
    );
    camera.lookAt(0, 0.38, -0.12);

    renderer.render(scene, camera);
  }

  requestAnimationFrame(renderFrame);
})();
