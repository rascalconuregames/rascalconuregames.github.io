import * as THREE from 'three';
import { buildMap, rayBox, rayMap, collides } from './map.js';
import { makeSoldier, makeGun, TEAMS } from './soldier.js';
import { hostRoom, joinRoom, ticker } from './net.js';
import { initSound, shotSound, beep } from './sound.js';

const $ = id => document.getElementById(id);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, 1, 0.05, 200);
camera.rotation.order = 'YXZ';
scene.add(camera);
const resize = () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
addEventListener('resize', resize); resize();
buildMap(scene);

// birinci şahıs silah
const view = new THREE.Group(); camera.add(view);
const vm = makeGun(view);
vm.gun.rotation.y = Math.PI; vm.gun.scale.setScalar(.45);
view.position.set(.2, -.22, -.15);
for (const [z, x] of [[-.17, .025], [-.37, -.045]]) {
  const hand = new THREE.Mesh(new THREE.BoxGeometry(.08, .08, .22), new THREE.MeshLambertMaterial({ color: 0xd9a27c }));
  hand.position.set(x, -.09, z + .08); view.add(hand);
}

const me = { id: null, team: 0, x: 0, y: 0, z: -21, vy: 0, yaw: Math.PI, pitch: 0, crouch: false, grounded: true,
  hp: 100, dead: false, ammo: 30, reloadT: -1, cool: 0, recoil: 0, life: 0 };
const remotes = new Map(), tracers = [], keys = {};
let net = null, roster = [], firing = false, flashT = 0, bob = 0;

const link = room => `${location.origin}${location.pathname}#oda=${room}`;
const joinCode = new URLSearchParams(location.hash.slice(1)).get('oda');
$('name').value = localStorage.getItem('ad') || '';
if (joinCode) $('play').textContent = 'Odaya katıl';

function lock() { renderer.domElement.requestPointerLock()?.catch?.(() => {}); }
function started() {
  $('hud').hidden = false; $('play').disabled = false; $('play').textContent = 'Oyuna dön'; $('name').disabled = true;
}
function fail(type) {
  const text = { 'peer-unavailable': 'Oda bulunamadı. Link eski olabilir.', closed: 'Oda kapandı.', timeout: 'Bağlanılamadı. İnternet bağlantın doğrudan bağlantıya izin vermiyor olabilir.' }[type] || 'Bağlantı hatası: ' + type;
  $('status').textContent = text; $('menu').hidden = false; $('play').disabled = true;
  document.exitPointerLock();
}

$('play').onclick = () => {
  initSound();
  if (net) { lock(); $('menu').hidden = true; return; }
  const name = $('name').value.trim() || 'Oyuncu';
  localStorage.setItem('ad', name);
  $('play').disabled = true; $('status').textContent = 'Bağlanıyor…';
  if (joinCode) {
    net = joinRoom(joinCode, name, onMessage, () => { started(); $('status').textContent = 'Bağlandın. Oyuna dön\'e bas.'; }, fail);
  } else {
    net = hostRoom(onMessage, room => {
      started(); net.send({ t: 'join', name });
      $('share').hidden = false; $('link').value = link(room);
      $('status').textContent = 'Linki arkadaşlarına at. Bu sekmeyi kapatma, sunucu sensin.';
    }, fail);
  }
};
$('copy').onclick = () => navigator.clipboard.writeText($('link').value).then(() => $('copy').textContent = 'Kopyalandı', () => $('link').select());

function message(text, ms = 2000) {
  const d = document.createElement('div'); d.textContent = text; $('feed').append(d);
  setTimeout(() => d.remove(), ms + 2000);
}

function addTracer(from, to) {
  const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
  const m = new THREE.Mesh(new THREE.BoxGeometry(.02, .02, Math.min(1.2, a.distanceTo(b))), new THREE.MeshBasicMaterial({ color: 0xfff2a0 }));
  m.position.copy(a); m.lookAt(b); scene.add(m);
  tracers.push({ m, to: b });
}

function onMessage(m) {
  if (m.t === 'welcome') { me.id = m.id; me.team = m.team; }
  else if (m.t === 'spawn') Object.assign(me, { x: m.x, y: 0, z: m.z, vy: 0, yaw: m.yaw, pitch: 0, hp: 100, dead: false, ammo: 30, reloadT: -1, life: m.life, team: m.team });
  else if (m.t === 'snap') snapshot(m);
  else if (m.t === 'shot' && m.id !== me.id) {
    const r = remotes.get(m.id);
    if (!r) return;
    r.model.fire();
    addTracer(r.model.flash.getWorldPosition(new THREE.Vector3()).toArray(), m.to);
    shotSound(Math.max(.08, 1 - Math.hypot(r.x - me.x, r.z - me.z) / 40) * .7);
  }
  else if (m.t === 'reload') remotes.get(m.id)?.model.reload();
  else if (m.t === 'hurt') {
    if (m.id === me.id) { $('hurt').style.opacity = 1; beep(120); } else remotes.get(m.id)?.model.hit();
    if (m.by === me.id) { $('marker').style.opacity = 1; beep(900); }
  }
  else if (m.t === 'kill') message(`${m.byName} ${m.head ? '⌖' : '➜'} ${m.victimName}`, 3000);
  else if (m.t === 'info') message(m.text);
  else if (m.t === 'win') { $('center').dataset.win = `${TEAMS[m.team].name} takım kazandı!`; setTimeout(() => delete $('center').dataset.win, 8000); }
  else if (m.t === 'full') fail('Oda dolu');
}

function snapshot(m) {
  roster = m.players;
  $('sRed').textContent = m.score[0]; $('sBlue').textContent = m.score[1];
  const seen = new Set();
  for (const p of m.players) {
    if (p.id === me.id) { me.hp = p.hp; me.dead = p.dead; continue; }
    seen.add(p.id);
    let r = remotes.get(p.id);
    if (!r) {
      r = { model: makeSoldier(p.team), buf: [], team: p.team, x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: 0, speed: 0, tag: nameTag(p) };
      r.model.root.add(r.tag); scene.add(r.model.root); remotes.set(p.id, r);
    }
    r.tag.visible = p.team === me.team && !p.dead; // isim sadece takım arkadaşında
    r.buf.push({ at: performance.now(), ...p });
    if (r.buf.length > 20) r.buf.shift();
  }
  for (const [id, r] of remotes) if (!seen.has(id)) { scene.remove(r.model.root); remotes.delete(id); }
}

function nameTag(p) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 48;
  const g = c.getContext('2d');
  g.font = 'bold 30px system-ui'; g.textAlign = 'center'; g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 5;
  g.strokeText(p.name, 128, 34); g.fillText(p.name, 128, 34);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c) }));
  s.scale.set(1.6, .3, 1); s.position.y = 2.45;
  return s;
}

// diğer oyuncuları 100 ms geriden, iki paket arasında yumuşatarak göster
function updateRemote(r, dt) {
  const t = performance.now() - 100;
  let a = r.buf[0], b = r.buf[r.buf.length - 1];
  for (let i = r.buf.length - 1; i > 0; i--) if (r.buf[i - 1].at <= t) { a = r.buf[i - 1]; b = r.buf[i]; break; }
  const k = b.at > a.at ? Math.max(0, Math.min(1, (t - a.at) / (b.at - a.at))) : 1;
  const mix = key => a[key] + (b[key] - a[key]) * k;
  const jump = Math.hypot(b.x - a.x, b.z - a.z) > 4;
  const x = jump ? b.x : mix('x'), z = jump ? b.z : mix('z');
  const v = Math.hypot(x - r.x, z - r.z) / Math.max(dt, .001);
  r.speed += ((v > 30 ? 0 : v) - r.speed) * Math.min(1, dt * 10);
  Object.assign(r, { x, z, y: jump ? b.y : mix('y'), crouch: b.crouch, dead: b.dead });
  r.model.root.position.set(r.x, r.y, r.z);
  r.model.root.rotation.y = jump ? b.yaw : a.yaw + Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw)) * k;
  r.model.update(dt, { speed: r.speed, crouch: b.crouch, air: b.air, dead: b.dead, pitch: b.pitch });
}

const eye = () => me.crouch ? 1.2 : 1.58;

function fire() {
  me.cool = .11; me.ammo--; me.recoil = 1; flashT = .05; shotSound(.9);
  const spread = (me.grounded ? 0 : .06) + (keys.w || keys.a || keys.s || keys.d ? .02 : .004);
  const dir = new THREE.Vector3((Math.random() - .5) * spread, (Math.random() - .5) * spread, -1).normalize().applyEuler(camera.rotation);
  const o = [me.x, me.y + eye(), me.z], d = dir.toArray();
  let dist = rayMap(o, d), target = null, head = false;
  for (const [id, r] of remotes) {
    if (r.dead) continue;
    const drop = r.crouch ? .3 : 0;
    const h = rayBox(o, d, [r.x - .25, r.y + 1.33 - drop, r.z - .25], [r.x + .25, r.y + 1.85 - drop, r.z + .25]);
    const body = rayBox(o, d, [r.x - .32, r.y, r.z - .32], [r.x + .32, r.y + 1.33 - drop, r.z + .32]);
    const near = Math.min(h, body);
    if (near < dist) { dist = near; target = id; head = h <= body; }
  }
  const to = o.map((v, i) => v + d[i] * dist);
  addTracer(vm.flash.getWorldPosition(new THREE.Vector3()).toArray(), to);
  net.send({ t: 'shot', to });
  if (target) net.send({ t: 'hit', id: target, head });
  me.pitch = Math.min(1.55, me.pitch + .008);
}

function update(dt) {
  const active = !me.dead && $('menu').hidden;
  // hareket
  const wantCrouch = !!keys.c;
  if (wantCrouch) me.crouch = true;
  else if (me.crouch && !collides(me.x, me.y, me.z, 1.8)) me.crouch = false;
  const height = me.crouch ? 1.4 : 1.8;
  let fx = 0, fz = 0;
  if (active) { fz = (keys.w ? 1 : 0) - (keys.s ? 1 : 0); fx = (keys.d ? 1 : 0) - (keys.a ? 1 : 0); }
  const len = Math.hypot(fx, fz) || 1;
  const speed = (me.crouch ? 2.5 : keys.shift ? 3 : 5.5) / len;
  const sin = Math.sin(me.yaw), cos = Math.cos(me.yaw);
  const dx = (-sin * fz + cos * fx) * speed * dt, dz = (-cos * fz - sin * fx) * speed * dt;
  if (!me.dead) {
    if (!collides(me.x + dx, me.y, me.z, height)) me.x += dx;
    if (!collides(me.x, me.y, me.z + dz, height)) me.z += dz;
    if (active && keys[' '] && me.grounded) me.vy = 7;
    me.vy -= 20 * dt;
    const ny = me.y + me.vy * dt;
    me.grounded = false;
    if (ny <= 0) { me.y = 0; me.vy = 0; me.grounded = true; }
    else if (collides(me.x, ny, me.z, height)) { me.grounded = me.vy < 0; me.vy = 0; }
    else me.y = ny;
  }
  // silah
  me.cool -= dt;
  if (me.reloadT >= 0) { me.reloadT += dt; if (me.reloadT > 1.8) { me.reloadT = -1; me.ammo = 30; } }
  else if (active && me.id && (me.ammo === 0 || (keys.r && me.ammo < 30))) { me.reloadT = 0; net.send({ t: 'reload' }); }
  camera.position.set(me.x, me.y + (me.dead ? .4 : eye()), me.z);
  camera.rotation.set(me.pitch, me.yaw, me.dead ? .5 : 0);
  if (active && firing && me.cool <= 0 && me.ammo > 0 && me.reloadT < 0) fire();

  me.recoil *= Math.exp(-18 * dt);
  flashT -= dt; vm.flash.visible = flashT > 0;
  if ((fx || fz) && me.grounded) bob += dt * 10;
  const p = me.reloadT / 1.8, down = me.reloadT >= 0 ? Math.min(1, p * 5, (1 - p) * 5) : 0;
  view.visible = !me.dead;
  view.position.set(.2 + Math.sin(bob) * .008, -.22 + Math.abs(Math.cos(bob)) * .008 - down * .1, -.15 + me.recoil * .05);
  view.rotation.set(me.recoil * .04 - down * .5, 0, down * .4);
  vm.mag.position.y = (-2.8 - (me.reloadT >= 0 && p > .25 && p < .75 ? Math.sin((p - .25) * 2 * Math.PI) * 9 : 0)) / 16;

  for (const r of remotes.values()) updateRemote(r, dt);
  for (let i = tracers.length - 1; i >= 0; i--) {
    const t = tracers[i], left = t.m.position.distanceTo(t.to), step = 80 * dt;
    if (left <= step) { scene.remove(t.m); t.m.geometry.dispose(); t.m.material.dispose(); tracers.splice(i, 1); }
    else t.m.translateZ(step);
  }
  // arayüz
  $('hp').textContent = '✚ ' + me.hp;
  $('ammo').textContent = me.reloadT >= 0 ? 'Reload…' : me.ammo + ' / 30';
  $('center').textContent = $('center').dataset.win || (me.dead ? 'Öldün! Yeniden doğuyorsun…' : '');
  for (const id of ['hurt', 'marker']) $(id).style.opacity = Math.max(0, $(id).style.opacity - dt * 4);
  $('board').hidden = !keys.tab;
  if (keys.tab) drawBoard();
}

function drawBoard() {
  const table = document.createElement('table');
  const row = (cells, color) => {
    const tr = table.insertRow(); tr.style.color = color;
    for (const c of cells) tr.insertCell().textContent = c;
  };
  row(['Oyuncu', 'Öldürme', 'Ölüm'], '#aaa');
  for (const p of [...roster].sort((a, b) => a.team - b.team || b.kills - a.kills))
    row([p.name + (p.id === me.id ? ' (sen)' : ''), p.kills, p.deaths], p.team ? '#6bb4ff' : '#ff6b5e');
  $('board').replaceChildren(table);
}

const keyName = e => ({ KeyW: 'w', KeyA: 'a', KeyS: 's', KeyD: 'd', KeyC: 'c', KeyR: 'r', Space: ' ', ShiftLeft: 'shift', Tab: 'tab' })[e.code];
addEventListener('keydown', e => {
  const k = keyName(e);
  if (k && $('menu').hidden) { keys[k] = true; e.preventDefault(); }
});
addEventListener('keyup', e => { const k = keyName(e); if (k) keys[k] = false; });
addEventListener('mousedown', e => {
  if (!$('menu').hidden || e.button !== 0) return;
  if (document.pointerLockElement) firing = true; else lock();
});
addEventListener('mouseup', () => firing = false);
addEventListener('mousemove', e => {
  if (!document.pointerLockElement || me.dead) return;
  me.yaw -= e.movementX * .0022;
  me.pitch = Math.max(-1.55, Math.min(1.55, me.pitch - e.movementY * .0022));
});
document.addEventListener('pointerlockchange', () => {
  const locked = !!document.pointerLockElement;
  $('menu').hidden = locked;
  if (!locked) { firing = false; for (const k in keys) keys[k] = false; }
});
addEventListener('beforeunload', e => { if (net && !joinCode) e.preventDefault(); });
addEventListener('hashchange', () => location.reload());

ticker(50, () => { if (me.id && !me.dead) net.send({ t: 's', life: me.life, x: me.x, y: me.y, z: me.z, yaw: me.yaw + Math.PI, pitch: -me.pitch, crouch: me.crouch, air: !me.grounded }); });
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => { update(Math.min(clock.getDelta(), .05)); renderer.render(scene, camera); });
window.__game = { me, remotes };
