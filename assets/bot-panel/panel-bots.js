/* Bot panel artwork: two new fleet-family bots (Starlink broadband with a portable dish, military in camo)
   plus recoloured network bots. Built on the shared fleet bot builder (read-only copy linked here). */
import * as THREE from '../vendor/three.module.min.js';
import { createFleetBot, updateFleetBot, FLEETS } from './fleet-bots.js';

function camoTexture(seed) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const x = c.getContext('2d');
  let s = seed || 7; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  x.fillStyle = '#6f7a4a'; x.fillRect(0, 0, 512, 256);
  const cols = ['#3f4a2c', '#8a7a52', '#2b3122', '#9a8d62'];
  for (let k = 0; k < 46; k++) {
    x.fillStyle = cols[k % cols.length];
    const cx = rnd() * 512, cy = rnd() * 256, r = 18 + rnd() * 34;
    for (const ox of [-512, 0, 512]) {
      x.beginPath();
      const n = 9;
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2, rr = r * (0.65 + 0.5 * Math.abs(Math.sin(i * 2.3 + k)));
        const px = cx + ox + Math.cos(a) * rr * 1.35, py = cy + Math.sin(a) * rr * 0.9;
        i ? x.lineTo(px, py) : x.moveTo(px, py);
      }
      x.closePath(); x.fill();
    }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function roundedRectShape(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/* Small flat rectangular portable dish, drawn in our own style: rounded slab, darker face with a faint grid, glowing rim. No logo. */
export function makePortableDish() {
  const g = new THREE.Group();
  const W = 0.9, H = 0.66, D = 0.045;
  const geo = new THREE.ExtrudeGeometry(roundedRectShape(W, H, 0.09), { depth: D, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 3, curveSegments: 12 });
  geo.translate(0, 0, -D / 2);
  const navy = new THREE.MeshPhysicalMaterial({ color: 0x0b1f3a, metalness: 0.45, roughness: 0.3, clearcoat: 0.6 });
  const shell = new THREE.Mesh(geo, navy); // slim dark navy edge
  g.add(shell);
  // plain pale face, slightly inset, no grid and no logo
  const faceGeo = new THREE.ExtrudeGeometry(roundedRectShape(W - 0.07, H - 0.07, 0.07), { depth: 0.006, bevelEnabled: false, curveSegments: 10 });
  // plain bright blue face, the same material as the Starlink phone bot's solar wings; no grid and no logo
  const wingBlue = createFleetBot('starlink', { withOrbitRing: false }).mats.solarMat;
  const face = new THREE.Mesh(faceGeo, wingBlue);
  face.position.z = D / 2 + 0.01;
  g.add(face);
  // small kickstand on the back, angled out
  const standMat = navy;
  const stand = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.46, 0.022), standMat);
  stand.position.set(0.0, -0.24, -D / 2 - 0.18); stand.rotation.set(0.8, 0, 0);
  const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.3, 12), standMat);
  hinge.rotation.z = Math.PI / 2; hinge.position.set(0, -0.05, -D / 2 - 0.02);
  g.add(stand, hinge);
  return g;
}

export function createBroadbandBot() {
  const bot = createFleetBot('starlink', { withOrbitRing: false });
  // Broadband look: pearl-white body with a soft blue tint, no solar wings, holding a portable dish.
  const body = new THREE.MeshPhysicalMaterial({ color: 0xdfe9f5, metalness: 0.3, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.06, emissive: 0x3b6ea8, emissiveIntensity: 0.08 });
  const blue = new THREE.MeshStandardMaterial({ color: 0x9fdcff, emissive: 0x5ec8ff, emissiveIntensity: 0.35, roughness: 0.2 });
  bot.group.traverse(o => {
    if (!o.isMesh) return;
    if (o.material === bot.mats.bodyMat) o.material = body;
    if (o.material === bot.mats.accentMat) o.material = blue;
    // ear pods: pale Starlink blue
    if (o.material === bot.mats.trimMat && o.geometry.type === 'CylinderGeometry' && Math.abs(Math.abs(o.position.x) - 0.66) < 0.01) o.material = blue;
  });
  bot.accessoryGroup.children.forEach(ch => { ch.visible = false; }); // remove the phone-fleet solar wings
  // backpack: a slim broadband router-style box so the silhouette differs from behind too
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.42, 0.16), new THREE.MeshPhysicalMaterial({ color: 0x1b2a44, metalness: 0.5, roughness: 0.25, clearcoat: 0.8 }));
  pack.position.set(0, 0.86, -0.44);
  bot.group.add(pack);
  const dish = makePortableDish();
  dish.position.set(0.7, 0.66, 0.56);
  dish.rotation.set(-0.05, -0.7, 0.03);
  bot.group.add(dish);
  // right arm reaches forward to hold the dish
  bot.rightArm.rotation.set(-0.55, 0, -0.42);
  bot.leftArm.rotation.set(-0.2, 0, 0.1);
  bot.kind = 'broadband';
  bot.holdDish = dish;
  return bot;
}

export function createCamoBot() {
  const bot = createFleetBot('generic', { withOrbitRing: false });
  const tex = camoTexture(11);
  const camo = new THREE.MeshPhysicalMaterial({ map: tex, color: 0xffffff, metalness: 0.22, roughness: 0.34, clearcoat: 0.7, clearcoatRoughness: 0.18 });
  const camoTrim = new THREE.MeshPhysicalMaterial({ map: tex, color: 0x8a8a8a, metalness: 0.4, roughness: 0.35, clearcoat: 0.6 });
  const amber = new THREE.MeshStandardMaterial({ color: 0xd9c27a, emissive: 0x8a7a3a, emissiveIntensity: 0.7, roughness: 0.3 });
  bot.group.traverse(o => {
    if (!o.isMesh) return;
    if (o.material === bot.mats.bodyMat) o.material = camo;
    else if (o.material === bot.mats.trimMat) o.material = camoTrim;
    else if (o.material === bot.mats.accentMat) o.material = amber;
  });
  // helmet: a camo shell over the top of the head, leaving the visor clear
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.665, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.46), camo);
  helmet.scale.set(1.08, 0.95, 0.97); helmet.position.set(0, 0.03, 0);
  const brim = new THREE.Mesh(new THREE.TorusGeometry(0.69, 0.035, 10, 48), camoTrim);
  brim.rotation.x = Math.PI / 2; brim.scale.set(1.06, 0.96, 1); brim.position.set(0, 0.1, 0);
  bot.head.add(helmet, brim);
  bot.kind = 'camo';
  return bot;
}

export { createFleetBot, updateFleetBot, FLEETS };

function markerTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#f5c518'; x.fillRect(0, 0, 256, 256);
  x.fillStyle = '#111418';
  x.beginPath(); x.moveTo(128, 128); x.arc(128, 128, 128, -Math.PI / 2, 0); x.closePath(); x.fill();
  x.beginPath(); x.moveTo(128, 128); x.arc(128, 128, 128, Math.PI / 2, Math.PI); x.closePath(); x.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function hazardTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 32;
  const x = c.getContext('2d');
  x.fillStyle = '#f5c518'; x.fillRect(0, 0, 256, 32);
  x.fillStyle = '#111418';
  for (let i = -32; i < 288; i += 32) { x.beginPath(); x.moveTo(i, 32); x.lineTo(i + 16, 32); x.lineTo(i + 32, 0); x.lineTo(i + 16, 0); x.closePath(); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.repeat.set(6, 1); return t;
}

/* Generic mission bot as a crash-test dummy: mid-grey body, yellow ears and antenna tip,
   quartered yellow and black marker on the chest, one thin black and yellow hazard band at the waist. */
export function createDummyBot() {
  const bot = createFleetBot('generic', { withOrbitRing: false });
  const grey = new THREE.MeshPhysicalMaterial({ color: 0x8b95a3, metalness: 0.3, roughness: 0.22, clearcoat: 0.9, clearcoatRoughness: 0.08 });
  const yellow = new THREE.MeshPhysicalMaterial({ color: 0xf5c518, metalness: 0.2, roughness: 0.25, clearcoat: 0.8, emissive: 0x6b5200, emissiveIntensity: 0.25 });
  bot.group.traverse(o => {
    if (!o.isMesh) return;
    if (o.material === bot.mats.bodyMat) o.material = grey;
    else if (o.material === bot.mats.accentMat) o.material = yellow;
  });
  // chest: hide the glowing ring, put the quartered marker on the dark chest plate
  let chest = null;
  bot.group.children.forEach(o => {
    if (o.isMesh && o.geometry.type === 'TorusGeometry' && Math.abs(o.position.y - 0.84) < 0.01) o.visible = false;
    if (o.isMesh && o.geometry.type === 'CylinderGeometry' && Math.abs(o.position.y - 0.84) < 0.01) chest = o;
  });
  const marker = new THREE.Mesh(new THREE.CircleGeometry(0.2, 48), new THREE.MeshStandardMaterial({ map: markerTexture(), roughness: 0.35, metalness: 0.1 }));
  marker.position.set(0, 0.84, 0.432);
  bot.group.add(marker);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.205, 0.014, 8, 48), new THREE.MeshStandardMaterial({ color: 0x2a3038, metalness: 0.5, roughness: 0.3 }));
  rim.position.set(0, 0.84, 0.433);
  bot.group.add(rim);
  // one thin hazard band round the waist (lower torso)
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.468, 0.455, 0.075, 48, 1, true), new THREE.MeshStandardMaterial({ map: hazardTexture(), roughness: 0.4, metalness: 0.1, side: THREE.DoubleSide }));
  band.scale.set(1.045, 1, 0.885);
  band.position.set(0, 0.5, 0);
  bot.group.add(band);
  bot.kind = 'dummy';
  return bot;
}
