/* Lightweight studio RoomEnvironment for PMREMGenerator reflections (adapted from Three.js addons, MIT). */
import * as THREE from '../vendor/three.module.min.js';

export class RoomEnvironment extends THREE.Scene {
  constructor() {
    super();
    const geometry = new THREE.BoxGeometry();
    geometry.deleteAttribute('uv');
    const roomMaterial = new THREE.MeshStandardMaterial({ side: THREE.BackSide });
    const boxMaterial = new THREE.MeshStandardMaterial();
    const mainLight = new THREE.PointLight(0xffffff, 900, 28, 2);
    mainLight.position.set(0.418, 16.199, 0.300);
    this.add(mainLight);

    const room = new THREE.Mesh(geometry, roomMaterial);
    room.position.set(-0.757, 13.219, 0.717);
    room.scale.set(31.713, 28.305, 28.591);
    this.add(room);

    const boxes = [
      [[-10.906, 2.009, 1.846], [0, -0.195, 0], [2.328, 7.905, 4.651]],
      [[-5.607, -0.754, -0.758], [0, 0.994, 0], [1.970, 1.534, 3.955]],
      [[6.167, 0.857, 7.803], [0, 0.561, 0], [3.927, 6.285, 3.687]],
      [[-2.017, 0.018, 6.124], [0, 0.333, 0], [2.002, 4.566, 2.064]],
      [[2.291, -0.756, -2.621], [0, -0.286, 0], [1.546, 1.552, 1.496]],
      [[-2.193, -0.369, -5.547], [0, 0.516, 0], [3.875, 3.487, 2.986]],
    ];
    for (const [p, r, s] of boxes) {
      const m = new THREE.Mesh(geometry, boxMaterial);
      m.position.set(...p); m.rotation.set(...r); m.scale.set(...s);
      this.add(m);
    }

    const lights = [
      [[0xffffff, 17], [-16.116, 14.37, 8.208], [0.1, 2.428, 2.739]],
      [[0xbce8ff, 44], [-14.904, 12.198, -1.832], [0.15, 4.265, 6.331]],
      [[0x93d8ff, 18], [-0.462, 8.89, 14.520], [4.38, 5.441, 0.088]],
      [[0xffffff, 38], [3.235, 11.486, -12.541], [2.5, 2.0, 0.1]],
      [[0xfff2d8, 85], [0.095, 26.5, 0.2], [6.0, 0.1, 6.0]],
    ];
    for (const [[col, intensity], p, s] of lights) {
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(intensity) });
      const m = new THREE.Mesh(geometry, mat);
      m.position.set(...p); m.scale.set(...s);
      this.add(m);
    }
  }
  dispose() {
    this.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) obj.material.dispose();
    });
  }
}

export function applyRoomEnvironment(renderer, scene, intensity = 0.85) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = new RoomEnvironment();
  const rt = pmrem.fromScene(env, 0.04);
  scene.environment = rt.texture;
  if ('environmentIntensity' in scene) scene.environmentIntensity = intensity;
  env.dispose();
  pmrem.dispose();
  return rt;
}
