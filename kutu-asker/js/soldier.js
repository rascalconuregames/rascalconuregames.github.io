import * as THREE from 'three';

const U = 1 / 16;
const SKIN = 0xd9a27c, BOOT = 0x26211c, GUN = 0x23262b, WOOD = 0x6e4a2b, PANTS = 0x4d4a3d;
export const TEAMS = [
  { name: 'Kırmızı', shirt: 0x8c3a32, vest: 0x4a1f1c, helm: 0x6b2a24 },
  { name: 'Mavi', shirt: 0x35598c, vest: 0x1c2b4a, helm: 0x243f6b },
];
const lerp = (a, b, k) => a + (b - a) * k;

function builder() {
  const mats = {};
  const mat = c => mats[c] ??= new THREE.MeshLambertMaterial({ color: c });
  const box = (parent, w, h, d, color, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w * U, h * U, d * U), mat(color));
    m.position.set(x * U, y * U, z * U); m.castShadow = true; parent.add(m); return m;
  };
  const group = (parent, x = 0, y = 0, z = 0) => {
    const g = new THREE.Group(); g.position.set(x * U, y * U, z * U); parent.add(g); return g;
  };
  return { box, group, mats };
}

export function makeGun(parent) {
  const { box, group } = builder();
  const gun = group(parent);
  box(gun, 1.6, 2.6, 9, GUN, 0, .5, 10); box(gun, 1.4, 2.8, 4, WOOD, 0, 0, 4);
  box(gun, 1.8, 1.8, 5, WOOD, 0, .4, 16); box(gun, .8, .8, 5, GUN, 0, .8, 20.5);
  box(gun, 1, 3, 1.6, GUN, 0, -2, 8); box(gun, .6, 1, 1, GUN, 0, 2.2, 13);
  const mag = box(gun, 1.2, 4.5, 2.2, 0x3a3f46, 0, -2.8, 12);
  const flash = group(gun, 0, .8, 25);
  const fm = new THREE.MeshBasicMaterial({ color: 0xffd34d });
  for (const [w, h, d] of [[5, 1.2, 1.2], [1.2, 5, 1.2], [2.4, 2.4, 4]])
    flash.add(new THREE.Mesh(new THREE.BoxGeometry(w * U, h * U, d * U), fm));
  flash.visible = false;
  return { gun, mag, flash };
}

// Ayakları orijinde, +Z yönüne bakar.
export function makeSoldier(team) {
  const { box, group, mats } = builder();
  const col = TEAMS[team];
  const root = new THREE.Group();
  const man = group(root);
  const leg = x => { const g = group(man, x, 12, 0); box(g, 4, 9, 4, PANTS, 0, -4.5, 0); box(g, 4.2, 3, 4.6, BOOT, 0, -10.5, .3); return g; };
  const legR = leg(-2), legL = leg(2);
  const upper = group(man, 0, 12, 0);
  box(upper, 8, 12, 4, col.shirt, 0, 6, 0); box(upper, 8.6, 8, 4.8, col.vest, 0, 6.5, 0);
  box(upper, 2, 2.5, 1, col.helm, -2, 4.5, 2.8); box(upper, 2, 2.5, 1, col.helm, .5, 4.5, 2.8);
  box(upper, 8.2, 1.4, 4.2, BOOT, 0, .7, 0);
  const head = group(upper, 0, 12, 0);
  box(head, 8, 8, 8, SKIN, 0, 4, 0); box(head, 8.8, 3, 8.8, col.helm, 0, 7.2, 0); box(head, 8.8, 4, 1, col.helm, 0, 4, -4);
  for (const s of [-1, 1]) { box(head, 1.6, 1, .3, 0xffffff, 2 * s, 4, 4.05); box(head, .8, 1, .4, 0x22303a, 1.6 * s, 4, 4.1); }
  box(head, 3, .8, .3, 0x8a5a44, 0, 1.5, 4.05);
  const aim = group(upper, 0, 10, 0);
  const arm = (x, z, ry) => {
    const g = group(aim, x, 0, z); g.rotation.order = 'YXZ'; g.rotation.set(-Math.PI / 2, ry, 0);
    box(g, 4, 8, 4, col.shirt, 0, -2, 0); box(g, 3.8, 4, 3.8, SKIN, 0, -8, 0); box(g, 4, 2, 4, BOOT, 0, -10, 0);
    return g;
  };
  arm(-6, -2, .1);
  const armL = arm(6, 1, -.7);
  const { gun, mag, flash } = makeGun(aim);
  gun.position.set(-3 * U, -.5 * U, 0);
  root.scale.setScalar(.9);

  let speed = 0, phase = 0, crouchK = 0, recoil = 0, flashT = 0, reloadT = -1, hitT = 0, deadT = -1;
  return {
    root, flash,
    fire() { recoil = 1; flashT = .05; flash.rotation.z = Math.random() * 3; },
    reload() { reloadT = 0; },
    hit() { hitT = .2; },
    update(dt, s) {
      deadT = s.dead ? (deadT < 0 ? 0 : deadT + dt) : -1;
      speed = lerp(speed, s.dead ? 0 : Math.min(s.speed / 3, 2), 1 - Math.exp(-10 * dt));
      crouchK = lerp(crouchK, s.crouch && !s.dead ? 1 : 0, 1 - Math.exp(-12 * dt));
      phase += dt * (speed > 1 ? 5 + speed * 3.5 : 8);
      const air = s.air && !s.dead ? 1 : 0;
      const amp = Math.min(speed, 1) * .65 + Math.max(speed - 1, 0) * .35;
      const swing = Math.sin(phase) * amp * (1 - air);
      legR.rotation.x = swing - air * .7 - crouchK * .55;
      legL.rotation.x = -swing + air * .35 + crouchK * .25;
      const drop = crouchK * 3.2 * U;
      legR.position.y = legL.position.y = 12 * U - drop;
      legR.position.z = legL.position.z = -crouchK * 2 * U;
      const bob = Math.abs(Math.cos(phase)) * Math.min(speed, 1.5) * .7 * U;
      upper.position.set(0, 12 * U - drop + bob, -crouchK * 2 * U);
      const lean = Math.max(speed - 1, 0) * .15 + crouchK * .3;
      upper.rotation.set(lean, Math.sin(phase) * amp * .08, 0);
      let r = 0, pull = 0;
      if (reloadT >= 0) {
        reloadT += dt; const p = reloadT / 1.8;
        if (p >= 1) reloadT = -1;
        else { r = Math.min(1, p * 5, (1 - p) * 5); pull = p > .25 && p < .75 ? Math.sin((p - .25) * 2 * Math.PI) : 0; }
      }
      mag.position.y = (-2.8 - pull * 9) * U;
      recoil = lerp(recoil, 0, 1 - Math.exp(-18 * dt));
      flashT -= dt; flash.visible = flashT > 0;
      head.rotation.x = s.pitch * .8 - lean * .8 + r * .3;
      aim.rotation.set(s.pitch - lean + r * .5 - recoil * .07, r * .15, 0);
      aim.position.z = -recoil * 1.2 * U;
      armL.rotation.set(-Math.PI / 2 + pull * .7, -.7 + pull * .25, 0);
      hitT -= dt;
      for (const m of Object.values(mats)) m.emissive.setHex(hitT > 0 ? 0x991100 : 0);
      const p = deadT < 0 ? 0 : Math.min(1, deadT / .55);
      man.rotation.z = p * p * Math.PI / 2;
      man.position.y = p * p * 4 * U;
    },
  };
}
