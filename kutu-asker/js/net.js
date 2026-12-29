// Odayı kuranın tarayıcısı sunucudur; diğerleri ona WebRTC ile bağlanır.
import { SPAWNS } from './map.js';

const MAX_PLAYERS = 12, WIN_SCORE = 50;
const num = (v, lim) => Number.isFinite(v) ? Math.max(-lim, Math.min(lim, v)) : 0;
const newPeer = id => new Peer(id, window.PEER_OPTS);

// Arka plandaki sekmede de aksamayan zamanlayıcı
export function ticker(ms, fn) {
  const url = URL.createObjectURL(new Blob([`setInterval(()=>postMessage(0),${ms})`], { type: 'text/javascript' }));
  new Worker(url).onmessage = fn;
}

export function hostRoom(onMessage, onReady, onError) {
  const room = Math.random().toString(36).slice(2, 8);
  const peer = newPeer('kutuasker-' + room);
  const players = new Map(), conns = new Map();
  let score = [0, 0], resetAt = 0;

  const broadcast = m => { for (const c of conns.values()) if (c.open) c.send(m); onMessage(m); };
  const sendTo = (id, m) => id === 'host' ? onMessage(m) : conns.get(id)?.send(m);

  function spawn(p) {
    // düşmanlardan en uzak doğma noktası
    const enemies = [...players.values()].filter(e => e.team !== p.team && !e.dead);
    const far = s => Math.min(99, ...enemies.map(e => Math.hypot(e.x - s.x, e.z - s.z))) + Math.random() * 4;
    const s = SPAWNS[p.team].map(s => [far(s), s]).sort((a, b) => b[0] - a[0])[0][1];
    Object.assign(p, { x: s.x, y: 0, z: s.z, yaw: s.yaw, hp: 100, dead: false, safeUntil: Date.now() + 2000, life: p.life + 1 });
    sendTo(p.id, { t: 'spawn', x: s.x, z: s.z, yaw: s.yaw, life: p.life, team: p.team });
  }

  function join(id, name) {
    const red = [...players.values()].filter(p => p.team === 0).length;
    const p = { id, name: String(name || 'Oyuncu').slice(0, 14), team: red <= players.size - red ? 0 : 1,
      pitch: 0, crouch: false, air: false, kills: 0, deaths: 0, life: 0, lastShot: 0 };
    players.set(id, p);
    sendTo(id, { t: 'welcome', id, team: p.team });
    spawn(p);
    broadcast({ t: 'info', text: `${p.name} katıldı (${players.size}/${MAX_PLAYERS})` });
  }

  function handle(id, m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'join') { if (!players.has(id)) join(id, m.name); return; }
    const p = players.get(id);
    if (!p || p.dead) return;
    if (m.t === 's' && m.life === p.life) {
      Object.assign(p, { x: num(m.x, 25), y: num(m.y, 10), z: num(m.z, 25), yaw: num(m.yaw, 1e6), pitch: num(m.pitch, 1.6), crouch: !!m.crouch, air: !!m.air });
    } else if (m.t === 'shot' && Array.isArray(m.to)) {
      p.safeUntil = 0;
      broadcast({ t: 'shot', id, to: m.to.slice(0, 3).map(v => num(v, 100)) });
    } else if (m.t === 'reload') {
      broadcast({ t: 'reload', id });
    } else if (m.t === 'hit') {
      const v = players.get(m.id);
      if (!v || v.dead || v.team === p.team || Date.now() < v.safeUntil || resetAt || Date.now() - p.lastShot < 40) return;
      p.lastShot = Date.now();
      v.hp -= m.head ? 100 : 25;
      broadcast({ t: 'hurt', id: v.id, by: id });
      if (v.hp > 0) return;
      v.hp = 0; v.dead = true; v.deaths++; v.respawnAt = Date.now() + 3000; p.kills++;
      score[p.team]++;
      broadcast({ t: 'kill', by: id, victim: v.id, byName: p.name, victimName: v.name, head: !!m.head });
      if (score[p.team] >= WIN_SCORE) { resetAt = Date.now() + 8000; broadcast({ t: 'win', team: p.team }); }
    }
  }

  function drop(id) {
    const p = players.get(id);
    conns.delete(id); players.delete(id);
    if (p) broadcast({ t: 'info', text: `${p.name} ayrıldı` });
  }

  peer.on('connection', c => {
    c.on('open', () => {
      if (conns.size >= MAX_PLAYERS - 1) { c.send({ t: 'full' }); setTimeout(() => c.close(), 500); return; }
      conns.set(c.peer, c);
      c.on('data', m => handle(c.peer, m));
    });
    c.on('close', () => drop(c.peer));
    c.on('iceStateChanged', s => { if (s === 'failed' || s === 'disconnected' || s === 'closed') drop(c.peer); });
  });
  peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); });
  peer.on('error', e => { if (!players.size) onError(e.type); });
  peer.on('open', () => {
    onReady(room);
    ticker(50, () => {
      const now = Date.now();
      if (resetAt && now > resetAt) {
        resetAt = 0; score = [0, 0];
        for (const p of players.values()) { p.kills = p.deaths = 0; spawn(p); }
      }
      for (const p of players.values()) if (p.dead && now > p.respawnAt) spawn(p);
      broadcast({ t: 'snap', score, players: [...players.values()].map(({ lastShot, respawnAt, safeUntil, life, ...p }) => p) });
    });
  });
  return { send: m => handle('host', m) };
}

export function joinRoom(room, name, onMessage, onReady, onError) {
  const peer = newPeer();
  let conn, ready = false;
  const timer = setTimeout(() => onError('timeout'), 15000);
  peer.on('open', () => {
    conn = peer.connect('kutuasker-' + room, { reliable: true, serialization: 'json' });
    conn.on('open', () => { ready = true; clearTimeout(timer); conn.send({ t: 'join', name }); onReady(); });
    conn.on('data', onMessage);
    conn.on('close', () => onError('closed'));
  });
  peer.on('error', e => { clearTimeout(timer); onError(e.type); });
  return { send: m => { if (ready && conn.open) conn.send(m); } };
}
