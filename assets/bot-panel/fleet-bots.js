/* Full Duplex Shared 3D Fleet Bot Builder (Three.js ESM)
   Original glossy 3D operator characters matching the Carrier Bots on /compare/
   (no trademarked logos). Used on /launches/flight/ (riding with the payload & waving
   at deploy) and /satellites/ ("Meet the fleets" 3D lineup). */
import * as THREE from '../vendor/three.module.min.js';

export const FLEETS = {
  starlink: {
    key: 'starlink',
    name: 'Starlink',
    operator: 'SpaceX',
    color: '#00cfff',
    accent: '#7ce8ff',
    badge: 'Direct-to-cell live',
    accessory: 'wings',
    payloadKind: 'starlink',
    role: 'Flat-panel direct-to-cell and broadband satellites launched in stacked batches on Falcon 9 and Starship.',
  },
  ast: {
    key: 'ast',
    name: 'AST SpaceMobile',
    operator: 'AST SpaceMobile (BlueBird)',
    color: '#ff7b29',
    accent: '#ffd28a',
    badge: 'Direct-to-cell unfolding',
    accessory: 'array',
    payloadKind: 'ast',
    role: 'Huge unfolding phased-array BlueBird satellites designed to deliver broadband voice and data straight to standard phones.',
  },
  amazon: {
    key: 'amazon',
    name: 'Amazon Leo',
    operator: 'Amazon (formerly Project Kuiper)',
    color: '#fde047',
    accent: '#fef08a',
    badge: 'Broadband (dishes)',
    accessory: 'dishes',
    payloadKind: 'amazon',
    role: 'Low-Earth-orbit broadband constellation serving terminals and dishes (not ordinary smartphones today).',
  },
  lynk: {
    key: 'lynk',
    name: 'Lynk',
    operator: 'Elveo Mobile (Lynk + Omnispace)',
    color: '#34d399',
    accent: '#6ee7b7',
    badge: 'Direct-to-cell trials',
    accessory: 'tower',
    payloadKind: 'generic',
    role: 'Compact “cell towers in space” focused on standard-phone SMS and alerts with mobile operator partners.',
  },
  globalstar: {
    key: 'globalstar',
    name: 'Globalstar',
    operator: 'Globalstar (Apple partner)',
    color: '#a78bfa',
    accent: '#ddd6fe',
    badge: 'Live on recent iPhones',
    accessory: 'halo',
    payloadKind: 'generic',
    role: 'Second-generation LEO fleet powering Emergency SOS and satellite messaging on recent iPhones.',
  },
  skylo: {
    key: 'skylo',
    name: 'Skylo',
    operator: 'Skylo (partner GEO network)',
    color: '#f472b6',
    accent: '#fbcfe8',
    badge: 'Live via partner satellites',
    accessory: 'geo',
    payloadKind: 'generic',
    role: 'Standards-based NTN service running over partners’ existing geostationary satellites rather than its own fleet.',
  },
  generic: {
    key: 'generic',
    name: 'Orbital Mission',
    operator: 'Launch partner',
    color: '#cbd5e1',
    accent: '#f1f5f9',
    badge: 'Orbital mission',
    accessory: 'antenna',
    payloadKind: 'generic',
    role: 'Commercial or government orbital payload tracked in Full Duplex.',
  },
};

export function detectFleetKey(L) {
  if (!L) return 'generic';
  const hay = [L.tag, L.tc, L.m, L.r, L.pv, L.why].filter(Boolean).join(' ').toLowerCase();
  if (hay.includes('bluebird') || hay.includes('ast ') || hay.includes('spacemobile')) return 'ast';
  if (hay.includes('amazon leo') || hay.includes('kuiper')) return 'amazon';
  if (hay.includes('starlink')) return 'starlink';
  if (hay.includes('lynk') || hay.includes('elveo')) return 'lynk';
  if (hay.includes('globalstar')) return 'globalstar';
  if (hay.includes('skylo')) return 'skylo';
  return 'generic';
}

function makeGlowTex(hexStr) {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.32, hexStr);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.needsUpdate = true;
  return t;
}

/**
 * Builds a glossy 3D Fleet Bot character in the exact Carrier Bot visual language.
 * Returns { group, head, leftArm, rightArm, leftEye, rightEye, accessoryGroup, orbitRing, mats, fleet }.
 */
export function createFleetBot(fleetKey, opts = {}) {
  const fleet = FLEETS[fleetKey] || FLEETS.generic;
  const scale = opts.scale != null ? opts.scale : 1;
  const withOrbitRing = !!opts.withOrbitRing;

  const col = new THREE.Color(fleet.color);
  const acc = new THREE.Color(fleet.accent);

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: col.clone(),
    metalness: 0.34,
    roughness: 0.16,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    emissive: col.clone(),
    emissiveIntensity: 0.14,
  });
  const trimMat = new THREE.MeshPhysicalMaterial({
    color: 0x101c31,
    metalness: 0.65,
    roughness: 0.22,
    clearcoat: 0.85,
  });
  const visorMat = new THREE.MeshPhysicalMaterial({
    color: 0x050b16,
    metalness: 0.2,
    roughness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: acc.clone(),
    emissive: col.clone(),
    emissiveIntensity: 1.15,
    roughness: 0.2,
    metalness: 0.2,
  });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xeef9ff });
  const solarMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b3556,
    emissive: col.clone(),
    emissiveIntensity: 0.32,
    metalness: 0.55,
    roughness: 0.18,
    clearcoat: 0.9,
  });

  const group = new THREE.Group();
  group.scale.setScalar(scale);

  // Feet / hover base
  const footGeo = new THREE.CapsuleGeometry(0.14, 0.16, 8, 14);
  const footL = new THREE.Mesh(footGeo, trimMat);
  footL.position.set(-0.22, 0.16, 0.02);
  footL.rotation.x = Math.PI / 2;
  const footR = new THREE.Mesh(footGeo, trimMat);
  footR.position.set(0.22, 0.16, 0.02);
  footR.rotation.x = Math.PI / 2;
  group.add(footL, footR);

  // Glossy rounded torso
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.46, 0.42, 12, 24), bodyMat);
  torso.position.set(0, 0.82, 0);
  torso.scale.set(1.04, 1.0, 0.88);
  group.add(torso);

  // Dark chest plate + glowing core ring
  const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.24, 0.08, 24), trimMat);
  chest.rotation.x = Math.PI / 2;
  chest.position.set(0, 0.84, 0.39);
  const chestRing = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.022, 10, 32), accentMat);
  chestRing.position.set(0, 0.84, 0.435);
  group.add(chest, chestRing);

  // Articulated arms (pivoted at shoulders so rightArm can wave!)
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.56, 1.0, 0);
  const armMeshL = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.38, 8, 16), bodyMat);
  armMeshL.position.set(-0.04, -0.22, 0);
  armMeshL.rotation.z = 0.14;
  const cuffL = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.018, 8, 20), accentMat);
  cuffL.rotation.x = Math.PI / 2;
  cuffL.position.set(-0.07, -0.38, 0);
  leftArm.add(armMeshL, cuffL);
  group.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.56, 1.0, 0);
  const armMeshR = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.38, 8, 16), bodyMat);
  armMeshR.position.set(0.04, -0.22, 0);
  armMeshR.rotation.z = -0.14;
  const cuffR = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.018, 8, 20), accentMat);
  cuffR.rotation.x = Math.PI / 2;
  cuffR.position.set(0.07, -0.38, 0);
  rightArm.add(armMeshR, cuffR);
  group.add(rightArm);

  // Head group
  const head = new THREE.Group();
  head.position.set(0, 1.72, 0);
  group.add(head);

  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.62, 28, 24), bodyMat);
  cranium.scale.set(1.08, 0.92, 0.95);
  head.add(cranium);

  // Glossy dark visor + glowing rim
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.52, 24, 18), visorMat);
  visor.scale.set(1.05, 0.72, 0.42);
  visor.position.set(0, -0.02, 0.42);
  const visorRim = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.016, 10, 44), accentMat);
  visorRim.scale.set(1.16, 0.76, 1);
  visorRim.position.set(0, -0.02, 0.47);
  head.add(visor, visorRim);

  // Expressive pill-capsule eyes
  const eyeGeo = new THREE.CapsuleGeometry(0.065, 0.10, 8, 16);
  const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
  leftEye.position.set(-0.19, 0.02, 0.60);
  leftEye.rotation.z = 0.06;
  const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
  rightEye.position.set(0.19, 0.02, 0.60);
  rightEye.rotation.z = -0.06;
  head.add(leftEye, rightEye);

  // Cute ear pods with glowing rings
  const earGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.11, 24);
  const earRingGeo = new THREE.TorusGeometry(0.135, 0.018, 8, 24);
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(earGeo, trimMat);
    ear.rotation.z = Math.PI / 2;
    ear.position.set(s * 0.66, 0.02, 0);
    const er = new THREE.Mesh(earRingGeo, accentMat);
    er.rotation.y = Math.PI / 2;
    er.position.set(s * 0.72, 0.02, 0);
    head.add(ear, er);
  }

  // Signal antenna on top of head
  const antStem = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.032, 0.30, 12), trimMat);
  antStem.position.set(0, 0.64, 0);
  const antOrb = new THREE.Mesh(new THREE.SphereGeometry(0.072, 16, 14), accentMat);
  antOrb.position.set(0, 0.82, 0);
  head.add(antStem, antOrb);

  // --- Fleet-Specific Signature Accessories (Original, No Logos) ---
  const accessoryGroup = new THREE.Group();
  group.add(accessoryGroup);

  if (fleet.accessory === 'wings') {
    // Starlink: sleek twin flat-panel solar wings mounted on back
    for (const s of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.30, 0.035), solarMat);
      wing.position.set(s * 0.92, 0.98, -0.34);
      wing.rotation.y = s * -0.18;
      const edge = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(0.88, 0.30, 0.038)),
        new THREE.LineBasicMaterial({ color: acc, transparent: true, opacity: 0.75 })
      );
      wing.add(edge);
      accessoryGroup.add(wing);
    }
  } else if (fleet.accessory === 'array') {
    // AST BlueBird: giant golden-grid phased-array panel behind shoulders
    const panel = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.15, 0.04), solarMat);
    panel.position.set(0, 1.25, -0.52);
    const frame = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1.78, 1.18, 0.045)),
      new THREE.LineBasicMaterial({ color: acc, transparent: true, opacity: 0.9 })
    );
    panel.add(frame);
    // Subtle cross-grid bars
    for (const gx of [-0.44, 0, 0.44]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.02, 1.14, 0.055), accentMat);
      bar.position.set(gx, 0, 0);
      panel.add(bar);
    }
    accessoryGroup.add(panel);
  } else if (fleet.accessory === 'dishes') {
    // Amazon Leo: dual gold-rimmed Ka-band broadband dishes flanking shoulders
    for (const s of [-1, 1]) {
      const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.08, 0.14, 24), trimMat);
      dish.rotation.x = Math.PI / 2 - 0.35;
      dish.rotation.z = s * -0.25;
      dish.position.set(s * 0.85, 1.28, -0.18);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.02, 8, 28), accentMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.07;
      dish.add(rim);
      accessoryGroup.add(dish);
    }
  } else if (fleet.accessory === 'tower') {
    // Lynk: twin cell-tower blade antennas rising behind head
    for (const s of [-1, 1]) {
      const mast = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.65, 0.04), trimMat);
      mast.position.set(s * 0.45, 2.02, -0.24);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 12), accentMat);
      tip.position.set(0, 0.35, 0);
      mast.add(tip);
      accessoryGroup.add(mast);
    }
  } else if (fleet.accessory === 'halo') {
    // Globalstar: violet SOS beacon halo ring
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.024, 10, 48), accentMat);
    halo.position.set(0, 1.55, -0.28);
    halo.rotation.x = 0.25;
    accessoryGroup.add(halo);
  } else if (fleet.accessory === 'geo') {
    // Skylo: sweeping geostationary relay arc above head
    const arc = new THREE.Mesh(new THREE.TorusGeometry(1.08, 0.024, 10, 48, Math.PI * 0.85), accentMat);
    arc.position.set(0, 1.58, -0.18);
    arc.rotation.z = Math.PI * 0.075;
    accessoryGroup.add(arc);
  }

  let orbitRing = null;
  if (withOrbitRing) {
    orbitRing = new THREE.Group();
    orbitRing.position.set(0, 1.38, 0);
    orbitRing.rotation.set(0.24, 0, -0.14);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.62, 0.018, 10, 72),
      new THREE.MeshBasicMaterial({ color: acc, transparent: true, opacity: 0.72 })
    );
    ring.rotation.x = Math.PI / 2;
    const sat = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.06, 0.10), accentMat);
    sat.position.set(1.62, 0, 0);
    orbitRing.add(ring, sat);
    orbitRing.userData.sat = sat;
    group.add(orbitRing);
  }

  // Optional soft glow sprite on antenna
  const glowSpr = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: makeGlowTex(fleet.color),
      transparent: true,
      opacity: 0.7,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  glowSpr.position.set(0, 0.82, 0);
  glowSpr.scale.set(0.42, 0.42, 1);
  head.add(glowSpr);

  return {
    group,
    head,
    leftArm,
    rightArm,
    leftEye,
    rightEye,
    accessoryGroup,
    orbitRing,
    fleet,
    mats: { bodyMat, trimMat, accentMat, solarMat },
  };
}

/**
 * Smoothly animates a Fleet Bot (idle float, blinking, optional happy wave at deploy).
 * Zero allocations per frame.
 */
export function updateFleetBot(bot, t, opts = {}) {
  if (!bot) return;
  const waving = !!opts.waving;
  // Gentle head look & idle sway
  bot.head.rotation.y = Math.sin(t * 0.9) * 0.14;
  bot.head.rotation.z = Math.sin(t * 0.65) * 0.04;

  // Natural blink every ~4.2 s
  const blinkMod = t % 4.2;
  const eyeScaleY = blinkMod > 4.06 ? 0.12 : 1.0;
  bot.leftEye.scale.y = eyeScaleY;
  bot.rightEye.scale.y = eyeScaleY;

  // Arms: wave excitedly during deploy, otherwise gentle idle swing
  if (waving) {
    bot.rightArm.rotation.z = 2.35 + Math.sin(t * 9.0) * 0.36;
    bot.leftArm.rotation.z = -0.35 + Math.sin(t * 2.2) * 0.08;
  } else {
    bot.rightArm.rotation.z = Math.sin(t * 1.6) * 0.09;
    bot.leftArm.rotation.z = -Math.sin(t * 1.6) * 0.09;
  }

  if (bot.orbitRing) {
    bot.orbitRing.rotation.y = t * 0.55;
  }
}
