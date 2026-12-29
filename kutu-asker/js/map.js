import * as THREE from 'three';

// [merkezX, merkezZ, genişlik, derinlik, yükseklik, renk]
const WALL = 0x8d8170, CRATE = 0x8a5f32, STONE = 0x9aa0a6, RED = 0xa8473d, BLUE = 0x3d69a8;
const half = [
  [-12, -12, 6, 1, 3, STONE], [12, -12, 6, 1, 3, STONE], [0, -13, 5, 1, 1.1, CRATE],
  [-15, -4, 2, 2, 2, CRATE], [-13, -4, 2, 2, 1, CRATE], [14, -5, 1, 7, 3, STONE],
  [-7, -7, 2, 2, 1, CRATE], [7, -8, 2, 2, 2, CRATE], [5, -8, 2, 2, 1, CRATE],
  [-5, -2.5, 1, 4, 3, STONE], [0, -4, 4, 1, 1.1, CRATE],
  [-20, -23, 8, 1, 2.5, RED],
];
export const BOXES = [
  [0, -25.5, 52, 1, 5, WALL], [0, 25.5, 52, 1, 5, WALL], [-25.5, 0, 1, 52, 5, WALL], [25.5, 0, 1, 52, 5, WALL],
  [0, 0, 2, 2, 3.5, STONE],
  ...half,
  // diğer yarı: merkeze göre simetrik
  ...half.map(([x, z, w, d, h, c]) => [-x, -z, w, d, h, c === RED ? BLUE : c]),
].map(([x, z, w, d, h, color]) => ({ min: [x - w / 2, 0, z - d / 2], max: [x + w / 2, h, z + d / 2], color }));

export const SPAWNS = [0, 1].map(team => [-10, -6, -2, 2, 6, 10].map(x => (
  { x, z: team === 0 ? -21 : 21, yaw: team === 0 ? Math.PI : 0 })));

export function buildMap(scene) {
  scene.background = new THREE.Color(0x8fb7d9);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x556070, 1.8));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5);
  sun.position.set(12, 30, 8); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30 });
  scene.add(sun);
  const c = document.createElement('canvas'); c.width = c.height = 2;
  const g = c.getContext('2d');
  g.fillStyle = '#b9a77f'; g.fillRect(0, 0, 2, 2); g.fillStyle = '#ab996f'; g.fillRect(0, 0, 1, 1); g.fillRect(1, 1, 1, 1);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(13, 13);
  tex.magFilter = THREE.NearestFilter; tex.colorSpace = THREE.SRGBColorSpace;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(52, 52), new THREE.MeshLambertMaterial({ map: tex }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  for (const b of BOXES) {
    const size = b.max.map((v, i) => v - b.min[i]);
    const geo = new THREE.BoxGeometry(...size);
    const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: b.color }));
    m.position.set(...b.max.map((v, i) => (v + b.min[i]) / 2));
    m.castShadow = m.receiveShadow = true; scene.add(m);
    m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0x3a3228 })));
  }
}

// ışın - kutu kesişimi; çarpma mesafesi ya da Infinity
export function rayBox(o, d, min, max) {
  let near = 0, far = Infinity;
  for (let i = 0; i < 3; i++) {
    const inv = 1 / d[i];
    let a = (min[i] - o[i]) * inv, b = (max[i] - o[i]) * inv;
    if (a > b) [a, b] = [b, a];
    near = Math.max(near, a); far = Math.min(far, b);
    if (near > far) return Infinity;
  }
  return near;
}
export function rayMap(o, d) {
  let best = d[1] < 0 ? -o[1] / d[1] : 100;
  for (const b of BOXES) best = Math.min(best, rayBox(o, d, b.min, b.max));
  return best;
}

export const RADIUS = 0.3;
export function collides(x, y, z, height) {
  return BOXES.some(b => x + RADIUS > b.min[0] && x - RADIUS < b.max[0] &&
    z + RADIUS > b.min[2] && z - RADIUS < b.max[2] && y < b.max[1] && y + height > b.min[1]);
}
