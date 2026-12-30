(() => {
  const stage = document.getElementById("sf-stage");
  const poster = document.getElementById("sf-poster");
  const videoA = document.getElementById("sf-video-a");
  const videoB = document.getElementById("sf-video-b");
  const transEl = document.getElementById("sf-transition");
  const skipEl = document.getElementById("sf-skip-cue");
  const playOverlay = document.getElementById("sf-play-overlay");
  const playBtn = document.getElementById("sf-play");
  const replayBtn = document.getElementById("sf-replay");
  const soundBtn = document.getElementById("sf-sound");
  const scrub = document.getElementById("sf-scrub");
  const markersEl = document.getElementById("sf-markers");
  const chaptersEl = document.getElementById("sf-chapters");
  const clockEl = document.getElementById("sf-clock");
  const missionClockEl = document.getElementById("sf-mission-clock");
  const phaseEl = document.getElementById("sf-phase");
  const captionEl = document.getElementById("sf-caption");
  const telGrid = document.getElementById("sf-telemetry");

  const mediaBase = "../../../assets/media/starship-film/";
  const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const CHAPTERS = [
    {
      id: "s01_launch",
      num: "1",
      short: "Launch",
      title: "Launch from Starbase",
      duration: 10.0,
      missionStart: 0,
      transition: "fade",
      skipCue: null,
      stillDesktop: "stills/s01_launch.jpg",
      alt: "Full Starship and Super Heavy stack lifting off from Starbase with 33 Raptor engines lit and deluge steam rolling across the pad",
    },
    {
      id: "s02_hotstage",
      num: "2",
      short: "Hot-stage",
      title: "Ascent and hot-staging",
      duration: 9.0,
      missionStart: 160,
      transition: "glare",
      skipCue: "Time skip: T+00:10 to T+02:40",
      stillDesktop: "stills/s02_hotstage.jpg",
      alt: "Starship upper stage igniting its six Raptor engines and separating from Super Heavy over the curved horizon of Earth",
    },
    {
      id: "s03_booster_catch",
      num: "3",
      short: "Booster catch",
      title: "Super Heavy tower catch",
      duration: 10.0,
      missionStart: 382,
      transition: "cloud",
      skipCue: "Time skip: T+02:49 to T+06:22",
      stillDesktop: "stills/s03_booster_catch.jpg",
      alt: "Super Heavy descending between the open Mechazilla chopstick arms at Starbase as the arms close to catch it",
    },
    {
      id: "s04_orbit_deploy",
      num: "4",
      short: "Starlink deploy",
      title: "Starlink satellite deploy",
      duration: 9.0,
      missionStart: 1200,
      transition: "dissolve",
      skipCue: "Time skip: T+06:32 to T+20:00",
      stillDesktop: "stills/s04_orbit_deploy.jpg",
      alt: "Starship in low Earth orbit releasing flat-packed Starlink satellites through its payload dispenser slot",
    },
    {
      id: "s05_reentry",
      num: "5",
      short: "Re-entry",
      title: "Plasma re-entry",
      duration: 9.0,
      missionStart: 2820,
      transition: "glare",
      skipCue: "Time skip: T+20:09 to T+47:00",
      stillDesktop: "stills/s05_reentry.jpg",
      alt: "Starship heat shield glowing inside a bright magenta and amber re-entry plasma sheath above the limb of Earth",
    },
    {
      id: "s06_flip",
      num: "6",
      short: "Flip",
      title: "Belly-flop and flip",
      duration: 9.0,
      missionStart: 3870,
      transition: "cloud",
      skipCue: "Time skip: T+47:09 to T+64:30",
      stillDesktop: "stills/s06_flip.jpg",
      alt: "Starship rotating from horizontal belly-flop to vertical on three Raptor engines well clear of the Starbase tower",
    },
    {
      id: "s07_ship_catch",
      num: "7",
      short: "Ship catch",
      title: "Starship tower catch",
      duration: 10.0,
      missionStart: 3879,
      transition: "dissolve",
      skipCue: "Continuous approach: T+64:39",
      stillDesktop: "stills/s07_ship_catch.jpg",
      alt: "Starship descending vertically into the Starbase tower chopstick arms as they clamp shut and engines cut off",
    },
  ];

  // Cumulative film timeline offsets
  let totalDur = 0;
  for (const ch of CHAPTERS) {
    ch.start = totalDur;
    totalDur += ch.duration;
    ch.end = totalDur;
  }

  let telemetry = null;
  let currentIdx = 0;
  let activeSlot = 0; // 0 => videoA, 1 => videoB
  let playing = false;
  let loadedOnce = false;
  let rafId = null;
  let inTransition = false;
  let soundOn = false;
  let audioCtx = null;
  let rumbleGain = null;
  let rumbleFilter = null;

  function activeVideo() { return activeSlot === 0 ? videoA : videoB; }
  function preloadVideo() { return activeSlot === 0 ? videoB : videoA; }

  // One widescreen film for every screen size; phones show it in a 16:9 frame with the numbers below.
  function clipUrl(idx) {
    return mediaBase + "clips/desktop/" + CHAPTERS[idx].id + ".mp4";
  }

  function stillUrl(idx) {
    return mediaBase + CHAPTERS[idx].stillDesktop;
  }

  // Clips are fetched whole and played from memory, so scrubbing and seeking work even when the host ignores byte-range requests.
  const clipBlobs = {};
  function loadClip(url) {
    if (!clipBlobs[url]) {
      clipBlobs[url] = fetch(url)
        .then((r) => { if (!r.ok) throw new Error("Video request failed: " + r.status); return r.blob(); })
        .then((b) => URL.createObjectURL(b.type === "video/mp4" ? b : new Blob([b], { type: "video/mp4" })))
        .catch(() => url);
    }
    return clipBlobs[url];
  }
  let playToken = 0;

  function setMissionClock(sec) {
    missionClockEl.textContent = fmtMissionClock(sec) + " ";
    const note = document.createElement("span");
    note.className = "sf-clock-note";
    note.textContent = "illustrative";
    missionClockEl.appendChild(note);
  }

  function fmtMissionClock(sec) {
    const s = Math.max(0, Math.round(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    const mm = String(m).padStart(2, "0");
    const ss = String(r).padStart(2, "0");
    if (h > 0) return "T+" + String(h).padStart(2, "0") + ":" + mm + ":" + ss;
    return "T+" + mm + ":" + ss;
  }

  function fmtFilmClock(sec) {
    const s = Math.max(0, Math.min(totalDur, sec));
    return s.toFixed(1) + " s / " + totalDur.toFixed(0) + " s";
  }

  function getChapterData(idx) {
    if (!telemetry) return null;
    const cid = CHAPTERS[idx].id;
    if (telemetry.scenes && telemetry.scenes[cid]) return telemetry.scenes[cid];
    if (Array.isArray(telemetry.chapters)) {
      return telemetry.chapters.find((c) => c.id === cid) || null;
    }
    return null;
  }

  function getFrameSample(idx, localTime) {
    const sc = getChapterData(idx);
    if (!sc || !sc.frames || !sc.frames.length) return null;
    const fps = sc.fps || telemetry.fps || 20;
    const fi = Math.max(0, Math.min(sc.frames.length - 1, Math.round(localTime * fps)));
    const raw = sc.frames[fi];
    const armDeg = raw.arm_angle_deg != null ? raw.arm_angle_deg : raw.arm_deg;
    const armState = raw.arm_state || (armDeg != null ? (armDeg <= 2.5 ? "CLOSED" : (armDeg < 20 ? "CLOSING" : "OPEN")) : "OPEN");
    return Object.assign({}, raw, {
      caption: raw.caption || sc.caption || CHAPTERS[idx].title,
      vrate_ms: raw.vrate_ms != null ? raw.vrate_ms : (raw.v_rate_ms != null ? raw.v_rate_ms : 0),
      arm_angle_deg: armDeg != null ? armDeg : 24,
      arm_state: armState,
      sats_deployed: raw.sats_deployed != null ? raw.sats_deployed : raw.deployed,
      sats_total: raw.deployed_total || 6,
      tower_dist_m: raw.tower_dist_m != null ? raw.tower_dist_m : raw.dist_m,
    });
  }

  function setTelemetryCells(cells) {
    telGrid.innerHTML = cells.map((c) => (
      '<div class="sf-cell">' +
        '<span class="sf-label">' + c.label + '</span>' +
        '<span class="sf-val' + (c.accent ? ' is-accent' : '') + '">' + c.value + '</span>' +
      '</div>'
    )).join("");
  }

  function updateHUD(idx, localTime) {
    const ch = CHAPTERS[idx];
    const f = getFrameSample(idx, localTime);
    const globalT = ch.start + Math.max(0, Math.min(ch.duration, localTime));
    clockEl.textContent = fmtFilmClock(globalT);
    if (document.activeElement !== scrub) {
      scrub.value = String(Math.round((globalT / totalDur) * 1000));
    }

    if (!f) {
      phaseEl.textContent = ch.title.toUpperCase();
      setMissionClock(ch.missionStart + localTime);
      return;
    }

    phaseEl.textContent = f.phase || ch.title.toUpperCase();
    setMissionClock(f.mission_t);
    captionEl.textContent = f.caption || ch.title;

    const altStr = f.alt_m >= 1000 ? (f.alt_m / 1000).toFixed(1) + " km" : f.alt_m.toFixed(1) + " m";
    const spdStr = f.speed_kmh >= 1000 ? Math.round(f.speed_kmh).toLocaleString("en-GB") + " km/h" : f.speed_kmh.toFixed(1) + " km/h";
    const vrateStr = (f.vrate_ms >= 0 ? "+" : "") + f.vrate_ms.toFixed(1) + " m/s";

    // Phase-adapted telemetry bar (one clean 5-cell bar that changes by phase)
    if (ch.id === "s01_launch") {
      setTelemetryCells([
        { label: "Altitude", value: altStr },
        { label: "Speed", value: spdStr },
        { label: "Climb rate", value: vrateStr },
        { label: "Booster Raptors", value: f.engines_lit + " / " + f.engines_total, accent: f.engines_lit > 0 },
        { label: "Tower arms", value: f.arm_state },
      ]);
    } else if (ch.id === "s02_hotstage") {
      setTelemetryCells([
        { label: "Altitude", value: altStr },
        { label: "Speed", value: spdStr },
        { label: "Climb rate", value: vrateStr },
        { label: "Engines lit", value: f.engines_lit + " / " + f.engines_total, accent: true },
        { label: "Stage", value: f.phase },
      ]);
    } else if (ch.id === "s03_booster_catch") {
      setTelemetryCells([
        { label: "Altitude", value: altStr },
        { label: "Speed", value: spdStr },
        { label: "Vertical rate", value: vrateStr },
        { label: "Booster Raptors", value: f.engines_lit + " / 33", accent: f.engines_lit > 0 },
        { label: "Chopstick arms", value: f.arm_angle_deg.toFixed(0) + " deg " + f.arm_state, accent: f.arm_state === "CLOSED" },
      ]);
    } else if (ch.id === "s04_orbit_deploy") {
      const sats = f.sats_deployed != null ? f.sats_deployed + " / " + (f.sats_total || 6) : "Deploying";
      setTelemetryCells([
        { label: "Orbit altitude", value: altStr },
        { label: "Orbital speed", value: spdStr },
        { label: "Starlinks out", value: sats, accent: true },
        { label: "Ship Raptors", value: f.engines_lit + " / 6" },
        { label: "Mode", value: "COAST & DEPLOY" },
      ]);
    } else if (ch.id === "s05_reentry") {
      setTelemetryCells([
        { label: "Altitude", value: altStr },
        { label: "Speed", value: spdStr },
        { label: "Descent rate", value: vrateStr },
        { label: "Heat shield", value: "PEAK PLASMA", accent: true },
        { label: "Ship Raptors", value: "0 / 6" },
      ]);
    } else if (ch.id === "s06_flip") {
      const clearStr = f.tower_dist_m != null ? f.tower_dist_m.toFixed(0) + " m clear" : "Clear";
      setTelemetryCells([
        { label: "Altitude", value: altStr },
        { label: "Speed", value: spdStr },
        { label: "Pitch", value: (f.pitch_deg != null ? f.pitch_deg.toFixed(0) : "0") + " deg", accent: true },
        { label: "Tower offset", value: clearStr },
        { label: "Ship Raptors", value: f.engines_lit + " / 6", accent: f.engines_lit > 0 },
      ]);
    } else {
      setTelemetryCells([
        { label: "Altitude", value: altStr },
        { label: "Speed", value: spdStr },
        { label: "Vertical rate", value: vrateStr },
        { label: "Ship Raptors", value: f.engines_lit + " / 6", accent: f.engines_lit > 0 },
        { label: "Chopstick arms", value: f.arm_angle_deg.toFixed(0) + " deg " + f.arm_state, accent: f.arm_state === "CLOSED" },
      ]);
    }

    updateAudio(ch.id, f);
  }

  function highlightChapter(idx) {
    chaptersEl.querySelectorAll(".sf-ch-btn").forEach((b, i) => {
      b.classList.toggle("is-active", i === idx);
      b.setAttribute("aria-pressed", i === idx ? "true" : "false");
    });
  }

  // Procedural mission audio (Web Audio filtered noise rumble keyed to live telemetry)
  function initAudio() {
    if (audioCtx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audioCtx = new AC();
    const bufSize = audioCtx.sampleRate * 2;
    const buf = audioCtx.createBuffer(1, bufSize, audioCtx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < bufSize; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.04 * white) / 1.04;
      data[i] = last * 2.8;
    }
    const src = audioCtx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    rumbleFilter = audioCtx.createBiquadFilter();
    rumbleFilter.type = "lowpass";
    rumbleFilter.frequency.value = 180;

    rumbleGain = audioCtx.createGain();
    rumbleGain.gain.value = 0;

    src.connect(rumbleFilter);
    rumbleFilter.connect(rumbleGain);
    rumbleGain.connect(audioCtx.destination);
    src.start();
  }

  function updateAudio(sceneId, f) {
    if (!audioCtx || !rumbleGain || !rumbleFilter) return;
    const now = audioCtx.currentTime;
    if (!soundOn || !playing) {
      rumbleGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }
    let level = 0.0;
    let freq = 160;
    if (sceneId === "s04_orbit_deploy") {
      level = 0.008; // near-vacuum quiet hum
      freq = 90;
    } else if (sceneId === "s05_reentry") {
      level = 0.14; // plasma buffeting rush
      freq = 520;
    } else if (f.engines_lit > 0) {
      level = Math.min(0.32, 0.08 + (f.engines_lit / 33) * 0.24);
      freq = f.engines_lit >= 10 ? 280 : 195;
    } else {
      level = 0.025; // coastal wind & venting hiss
      freq = 360;
    }
    rumbleGain.gain.setTargetAtTime(level, now, 0.1);
    rumbleFilter.frequency.setTargetAtTime(freq, now, 0.12);
  }

  function preloadNext(idx) {
    if (reducedMotion) return;
    const nextIdx = idx + 1;
    if (nextIdx >= CHAPTERS.length) return;
    const pv = preloadVideo();
    const url = clipUrl(nextIdx);
    if (pv.dataset.src !== url) {
      pv.dataset.src = url;
      loadClip(url).then((src) => {
        if (pv.dataset.src !== url || pv === activeVideo()) return;
        pv.src = src;
        pv.preload = "auto";
        pv.load();
      });
    }
  }

  function showStillForChapter(idx) {
    const ch = CHAPTERS[idx];
    poster.src = stillUrl(idx);
    poster.alt = ch.alt;
  }

  async function playChapter(idx, startOffset = 0, showEditCue = false) {
    currentIdx = Math.max(0, Math.min(CHAPTERS.length - 1, idx));
    highlightChapter(currentIdx);
    showStillForChapter(currentIdx);

    if (reducedMotion) {
      updateHUD(currentIdx, Math.min(CHAPTERS[currentIdx].duration * 0.55, startOffset || CHAPTERS[currentIdx].duration * 0.55));
      return;
    }

    const ch = CHAPTERS[currentIdx];
    const targetUrl = clipUrl(currentIdx);
    const token = ++playToken;
    const clipSrc = await loadClip(targetUrl);
    if (token !== playToken) return; // a newer request (scrub, chapter button) took over

    if (showEditCue && ch.skipCue) {
      inTransition = true;
      transEl.className = "sf-transition is-" + ch.transition + " is-on";
      skipEl.textContent = ch.skipCue;
      skipEl.classList.add("is-on");
      await new Promise((r) => setTimeout(r, 420));
    }

    // Reuse preloaded slot if it already matches targetUrl
    const pv = preloadVideo();
    if (pv.dataset.src === targetUrl && pv.readyState >= 2) {
      activeVideo().pause();
      activeVideo().classList.remove("is-active");
      activeSlot = activeSlot === 0 ? 1 : 0;
    }

    const v = activeVideo();
    if (v.dataset.src !== targetUrl || !v.getAttribute("src")) {
      v.dataset.src = targetUrl;
      v.src = clipSrc;
      v.preload = "auto";
      v.load();
    }
    v.classList.add("is-active");
    stage.classList.add("is-loaded");
    loadedOnce = true;

    const seekAndPlay = () => {
      try { v.currentTime = Math.max(0, Math.min(ch.duration - 0.05, startOffset)); } catch (_) {}
      if (playing) {
        const p = v.play();
        if (p && p.catch) p.catch(() => {});
      }
      updateHUD(currentIdx, startOffset);
      preloadNext(currentIdx);
    };

    if (v.readyState >= 1) {
      seekAndPlay();
    } else {
      v.addEventListener("loadedmetadata", seekAndPlay, { once: true });
    }

    if (showEditCue && ch.skipCue) {
      setTimeout(() => {
        transEl.classList.remove("is-on");
        skipEl.classList.remove("is-on");
        inTransition = false;
      }, 240);
    }
  }

  function tick() {
    if (playing && !inTransition && !reducedMotion) {
      const v = activeVideo();
      if (!v.paused && !v.ended) {
        updateHUD(currentIdx, v.currentTime);
      }
    }
    rafId = requestAnimationFrame(tick);
  }

  function onClipEnded(e) {
    if (e.target !== activeVideo() || !playing) return;
    if (currentIdx < CHAPTERS.length - 1) {
      playChapter(currentIdx + 1, 0, true);
    } else {
      playing = false;
      stage.classList.remove("is-playing");
      playBtn.textContent = "Play";
      updateHUD(currentIdx, CHAPTERS[currentIdx].duration);
    }
  }

  videoA.addEventListener("ended", onClipEnded);
  videoB.addEventListener("ended", onClipEnded);

  function togglePlay() {
    if (reducedMotion) return;
    if (!loadedOnce) {
      playing = true;
      stage.classList.add("is-playing");
      playBtn.textContent = "Pause";
      playChapter(currentIdx, 0, false);
      return;
    }
    const v = activeVideo();
    if (playing) {
      playing = false;
      v.pause();
      stage.classList.remove("is-playing");
      playBtn.textContent = "Play";
    } else {
      playing = true;
      stage.classList.add("is-playing");
      playBtn.textContent = "Pause";
      const p = v.play();
      if (p && p.catch) p.catch(() => {});
    }
  }

  function updateSound() {
    if (!soundBtn) return;
    soundBtn.textContent = soundOn ? "Sound: On" : "Sound: Off";
    soundBtn.setAttribute("aria-pressed", soundOn ? "true" : "false");
    if (soundOn && !audioCtx && (window.AudioContext || window.webkitAudioContext)) {
      const AC = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AC();
      const buf = audioCtx.createBuffer(1, audioCtx.sampleRate * 2, audioCtx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * 0.25;
      const src = audioCtx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      rumbleFilter = audioCtx.createBiquadFilter();
      rumbleFilter.type = "lowpass";
      rumbleFilter.frequency.value = 110;
      rumbleGain = audioCtx.createGain();
      rumbleGain.gain.value = 0.08;
      src.connect(rumbleFilter).connect(rumbleGain).connect(audioCtx.destination);
      src.start();
    }
    if (rumbleGain && audioCtx) {
      if (soundOn && audioCtx.state === "suspended") audioCtx.resume();
      rumbleGain.gain.value = soundOn ? 0.08 : 0.0;
    }
  }

  if (playBtn) playBtn.addEventListener("click", togglePlay);
  if (playOverlay) playOverlay.addEventListener("click", togglePlay);
  if (replayBtn) {
    replayBtn.addEventListener("click", () => {
      if (reducedMotion) { playChapter(0, 0, false); return; }
      playing = true;
      stage.classList.add("is-playing");
      if (playBtn) playBtn.textContent = "Pause";
      playChapter(0, 0, false);
    });
  }
  if (soundBtn) {
    soundBtn.addEventListener("click", () => { soundOn = !soundOn; updateSound(); });
  }
  if (scrub) {
    scrub.addEventListener("input", () => {
      const targetT = (Number(scrub.value) / 1000) * totalDur;
      let idx = 0;
      for (let i = 0; i < CHAPTERS.length; i++) {
        if (targetT >= CHAPTERS[i].start) idx = i;
      }
      const offset = Math.max(0, targetT - CHAPTERS[idx].start);
      playChapter(idx, offset, false);
    });
  }

  // Build chapter buttons
  if (chaptersEl) {
    chaptersEl.innerHTML = CHAPTERS.map((ch, i) => (
      '<button type="button" class="sf-ch-btn' + (i === 0 ? ' is-active' : '') + '" data-idx="' + i + '">' +
        '<span class="sf-ch-num">' + (i + 1) + '</span> ' + ch.short +
      '</button>'
    )).join("");
    chaptersEl.querySelectorAll(".sf-ch-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.idx);
        if (!reducedMotion) {
          playing = true;
          stage.classList.add("is-playing");
          if (playBtn) playBtn.textContent = "Pause";
        }
        playChapter(idx, 0, false);
      });
    });
  }

  // Keyboard: Space or K play/pause, Left/Right jump 2 s (or move between chapters when a chapter button has focus),
  // 1 to 7 jump to a chapter, R replay, Home/End start/end. Keys typed into form fields or links are left alone.
  function seekGlobal(t) {
    t = Math.max(0, Math.min(totalDur - 0.05, t));
    let idx = 0;
    for (let i = 0; i < CHAPTERS.length; i++) if (t >= CHAPTERS[i].start) idx = i;
    playChapter(idx, Math.max(0, t - CHAPTERS[idx].start), false);
  }
  function globalTime() {
    const v = activeVideo();
    return CHAPTERS[currentIdx].start + (loadedOnce && !reducedMotion ? (v.currentTime || 0) : 0);
  }
  function startChapter(idx) {
    if (!reducedMotion) {
      playing = true;
      stage.classList.add("is-playing");
      if (playBtn) playBtn.textContent = "Pause";
    }
    playChapter(idx, 0, false);
  }
  document.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    const t = e.target;
    const tag = t && t.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (t && t.isContentEditable)) return;
    const k = e.key;
    if (k === " " || k === "k" || k === "K") {
      if (tag === "BUTTON" || tag === "A" || tag === "SUMMARY") return; // let the focused control handle it
      if (reducedMotion) return;
      e.preventDefault();
      togglePlay();
    } else if (k === "ArrowRight" || k === "ArrowLeft") {
      const dir = k === "ArrowRight" ? 1 : -1;
      e.preventDefault();
      if (t && t.classList && t.classList.contains("sf-ch-btn")) {
        const next = Math.max(0, Math.min(CHAPTERS.length - 1, currentIdx + dir));
        startChapter(next);
        const nb = chaptersEl.querySelector('[data-idx="' + next + '"]');
        if (nb) nb.focus();
      } else if (!reducedMotion) {
        seekGlobal(globalTime() + dir * 2);
      }
    } else if (/^[1-7]$/.test(k)) {
      e.preventDefault();
      startChapter(Number(k) - 1);
    } else if (k === "r" || k === "R") {
      e.preventDefault();
      if (replayBtn) replayBtn.click();
    } else if (k === "Home" || k === "End") {
      if (reducedMotion) return;
      e.preventDefault();
      seekGlobal(k === "Home" ? 0 : totalDur - 0.1);
    }
  });

  // Initial poster & telemetry load
  if (poster) {
    poster.src = stillUrl(0);
    poster.alt = CHAPTERS[0].alt;
  }
  if (reducedMotion) {
    stage.classList.add("is-reduced");
  }
  updateHUD(0, 0);
  rafId = requestAnimationFrame(tick);

  fetch(mediaBase + "telemetry.json")
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (data) {
        telemetry = data;
        updateHUD(currentIdx, loadedOnce && !reducedMotion ? activeVideo().currentTime : 0);
      }
    })
    .catch(() => {});
})();
