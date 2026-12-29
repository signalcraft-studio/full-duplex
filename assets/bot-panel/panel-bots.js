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
export function makePortableDish(accent = '#9fdcff') {
  const g = new THREE.Group();
  const W = 0.86, H = 0.64, D = 0.08;
  const geo = new THREE.ExtrudeGeometry(roundedRectShape(W, H, 0.07), { depth: D, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 3, curveSegments: 10 });
  geo.translate(0, 0, -D / 2);
  const shell = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ color: 0xe6edf5, metalness: 0.25, roughness: 0.28, clearcoat: 0.8 }));
  g.add(shell);
  const faceGeo = new THREE.ExtrudeGeometry(roundedRectShape(W - 0.09, H - 0.09, 0.05), { depth: 0.012, bevelEnabled: false, curveSegments: 8 });
  const face = new THREE.Mesh(faceGeo, new THREE.MeshPhysicalMaterial({ color: 0x1b2a44, metalness: 0.5, roughness: 0.2, clearcoat: 1 }));
  face.position.z = D / 2 + 0.012;
  g.add(face);
  const gridMat = new THREE.LineBasicMaterial({ color: accent, transparent: true, opacity: 0.45 });
  const pts = [];
  for (let i = 1; i < 5; i++) { const gx = -(W - 0.09) / 2 + i * (W - 0.09) / 5; pts.push(new THREE.Vector3(gx, -(H - 0.13) / 2, 0), new THREE.Vector3(gx, (H - 0.13) / 2, 0)); }
  for (let j = 1; j < 4; j++) { const gy = -(H - 0.09) / 2 + j * (H - 0.09) / 4; pts.push(new THREE.Vector3(-(W - 0.13) / 2, gy, 0), new THREE.Vector3((W - 0.13) / 2, gy, 0)); }
  const grid = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), gridMat);
  grid.position.z = D / 2 + 0.026;
  g.add(grid);
  const rim = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(roundedRectShape(W - 0.02, H - 0.02, 0.07).getPoints(60).map(p => new THREE.Vector3(p.x, p.y, 0)), true), 120, 0.009, 6, true),
    new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 0.9, roughness: 0.3 }));
  rim.position.z = D / 2 + 0.014;
  g.add(rim);
  // small kickstand hint on the back
  const stand = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.16, 0.02), new THREE.MeshPhysicalMaterial({ color: 0x9aa8ba, metalness: 0.4, roughness: 0.3 }));
  stand.position.set(0, -0.1, -D / 2 - 0.03); stand.rotation.x = 0.5;
  g.add(stand);
  return g;
}

export function createBroadbandBot() {
  const bot = createFleetBot('starlink', { withOrbitRing: false });
  // Broadband look: pearl-white body with a soft blue tint, no solar wings, holding a portable dish.
  const body = new THREE.MeshPhysicalMaterial({ color: 0xdfe9f5, metalness: 0.3, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.06, emissive: 0x3b6ea8, emissiveIntensity: 0.08 });
  const blue = new THREE.MeshStandardMaterial({ color: 0x5ec8ff, emissive: 0x2aa8ee, emissiveIntensity: 1.0, roughness: 0.2 });
  bot.group.traverse(o => {
    if (!o.isMesh) return;
    if (o.material === bot.mats.bodyMat) o.material = body;
    if (o.material === bot.mats.accentMat) o.material = blue;
  });
  bot.accessoryGroup.children.forEach(ch => { ch.visible = false; }); // remove the phone-fleet solar wings
  // backpack: a slim broadband router-style box so the silhouette differs from behind too
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.42, 0.16), new THREE.MeshPhysicalMaterial({ color: 0x1b2a44, metalness: 0.5, roughness: 0.25, clearcoat: 0.8 }));
  pack.position.set(0, 0.86, -0.44);
  bot.group.add(pack);
  const dish = makePortableDish('#8fdbff');
  dish.position.set(0.7, 0.66, 0.56);
  dish.rotation.set(-0.12, -0.3, 0.04);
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
