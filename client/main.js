import * as THREE from 'three';
import { step, newState, DT, PLAYER, castMap, lookDir } from '../shared/sim.js';
import { WEAPONS, MAX_HP } from '../shared/weapons.js';
import { createWorld } from './world.js';
import { buildPlayer, buildViewmodel } from './models.js';
import { Sound } from './audio.js';

const $ = (id) => document.getElementById(id);
const INTERP_MS = 100;

// ------------------------------------------------------------------ settings
const settings = Object.assign(
  { sens: 6, fov: 90, vol: 60, shadows: true, scale: 100, name: '' },
  JSON.parse(localStorage.getItem('coj-settings') || '{}'),
);
const saveSettings = () => localStorage.setItem('coj-settings', JSON.stringify(settings));
$('sens').value = settings.sens; $('fov').value = settings.fov; $('vol').value = settings.vol;
$('shadows').checked = settings.shadows;
$('scale').value = settings.scale;
$('name').value = settings.name || '';
const urlRoom = new URLSearchParams(location.search).get('room');
$('room').value = (urlRoom || 'main').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 16) || 'main';

// ------------------------------------------------------------------ renderer / scene
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const applyScale = () => renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5) * settings.scale / 100);
applyScale();
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.autoClear = false;

// Detect software rendering (no usable GPU in the browser) and pick lighter defaults.
{
  const gl = renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const gpuName = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
  if (/swiftshader|basic render|llvmpipe|softpipe|warp|software/i.test(gpuName)) {
    $('gpuwarn').classList.remove('hidden');
    if (!localStorage.getItem('coj-settings')) {
      settings.scale = 60; settings.shadows = false;
      $('scale').value = 60; $('shadows').checked = false;
      applyScale();
    }
  }
}

const world = createWorld(settings);
const { scene, fx } = world;
const camera = new THREE.PerspectiveCamera(settings.fov, 1, 0.05, 500);
camera.rotation.order = 'YXZ';
scene.add(camera);

const vmScene = new THREE.Scene();
const vmCam = new THREE.PerspectiveCamera(62, 1, 0.01, 10);
vmScene.add(new THREE.HemisphereLight(0xffffff, 0x666666, 1.6));
const vmLight = new THREE.DirectionalLight(0xffffff, 2.2);
vmLight.position.set(1, 2, 1);
vmScene.add(vmLight);
const vm = buildViewmodel();
vmScene.add(vmCam);
vm.root.scale.setScalar(0.5);
vmCam.add(vm.root);
vm.root.traverse((o) => { o.frustumCulled = false; });

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = vmCam.aspect = w / h;
  camera.updateProjectionMatrix(); vmCam.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

const sound = new Sound();
sound.setVolume(settings.vol / 100);

// ------------------------------------------------------------------ state
let ws = null;
let connected = false;
let myId = 0;
let killLimit = 20;
const names = new Map();
const remotes = new Map(); // id -> Remote
const local = newState(0, 0, 0);
let alive = false;
let yaw = 0, pitch = 0;
let seq = 0;
let pending = [];
let hp = MAX_HP;
let curW = 0;
let ammo = WEAPONS.map((w) => w.mag);
let ammoSyncAt = 0;
let reloadingUntil = 0;
let nextFireLocal = 0;
let fireHeld = false, fireEdge = false, zoomHeld = false;
let serverOffset = 0; // serverTime - performance.now()
let haveOffset = false;
let rtt = 0;
let roundOver = false;
let paused = true;
let typing = false;
let deathAt = 0, respawnMs = 0;
const keys = new Set();

// view animation
const view = { recoil: 0, bob: 0, bobAmt: 0, switchT: 1, reloadT: -1, zoom: 0, flash: 0, kick: 0 };
let stepTimer = 0;
let fpsFrames = 0, fpsLast = performance.now(), fps = 0;

// ------------------------------------------------------------------ remote players
function makeTag() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, fog: false }));
  sp.scale.set(1.5, 0.375, 1);
  sp.position.y = 2.15;
  return { sprite: sp, canvas: c, tex, last: '' };
}
function drawTag(r) {
  const key = `${r.name}|${r.hp}`;
  if (r.tag.last === key) return;
  r.tag.last = key;
  const g = r.tag.canvas.getContext('2d');
  g.clearRect(0, 0, 256, 64);
  g.font = 'bold 28px system-ui, sans-serif';
  g.textAlign = 'center';
  g.lineWidth = 5; g.strokeStyle = 'rgba(0,0,0,.8)';
  g.strokeText(r.name, 128, 28);
  g.fillStyle = '#fff'; g.fillText(r.name, 128, 28);
  g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(48, 40, 160, 10);
  g.fillStyle = r.hp > 40 ? '#3ddc84' : '#ff5a4a';
  g.fillRect(49, 41, 158 * Math.max(0, r.hp) / MAX_HP, 8);
  r.tag.tex.needsUpdate = true;
}

function getRemote(id) {
  let r = remotes.get(id);
  if (!r) {
    const model = buildPlayer(((id * 0.37) % 1));
    model.setShadows(settings.shadows);
    r = {
      id, name: names.get(id) || '…', model, buf: [], hp: MAX_HP, alive: true, weapon: 0,
      lastX: 0, lastZ: 0, speed: 0, phase: 0, fall: 0, tag: makeTag(), stepT: 0, protect: false,
    };
    model.root.add(r.tag.sprite);
    scene.add(model.root);
    remotes.set(id, r);
  }
  return r;
}
function removeRemote(id) {
  const r = remotes.get(id);
  if (!r) return;
  scene.remove(r.model.root);
  r.tag.tex.dispose();
  remotes.delete(id);
}

function angleLerp(a, b, k) {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + d * k;
}

function updateRemotes(dt) {
  const renderT = performance.now() + serverOffset - INTERP_MS;
  const cam = camera.position;
  for (const r of remotes.values()) {
    const b = r.buf;
    if (b.length === 0) { r.model.root.visible = false; continue; }
    r.model.root.visible = true;
    while (b.length > 2 && b[1].t <= renderT) b.shift();
    let a = b[0], c = b[1] || b[0];
    let k = c.t === a.t ? 1 : Math.min(1, Math.max(0, (renderT - a.t) / (c.t - a.t)));
    if (renderT < a.t) k = 0;
    const x = a.x + (c.x - a.x) * k, y = a.y + (c.y - a.y) * k, z = a.z + (c.z - a.z) * k;
    const ry = angleLerp(a.yaw, c.yaw, k), rp = a.pitch + (c.pitch - a.pitch) * k;
    const m = r.model;
    const sp = Math.hypot(x - r.lastX, z - r.lastZ) / Math.max(dt, 1e-3);
    r.speed += (Math.min(sp, 9) - r.speed) * Math.min(1, dt * 12);
    r.lastX = x; r.lastZ = z;
    m.root.position.set(x, y, z);
    m.root.rotation.y = ry;
    m.upper.rotation.x = rp * 0.8;
    r.phase += r.speed * dt * 1.7;
    const sw = Math.sin(r.phase) * 0.9 * Math.min(1, r.speed / 5);
    m.legL.rotation.x = sw; m.legR.rotation.x = -sw;
    r.fall += ((r.alive ? 0 : 1) - r.fall) * Math.min(1, dt * 8);
    m.root.rotation.x = r.fall * (Math.PI / 2);
    m.root.position.y += r.fall * 0.15;
    r.tag.sprite.visible = r.alive;
    const dist = Math.hypot(x - cam.x, z - cam.z);
    r.tag.sprite.visible = r.alive && dist < 45;
    if (r.alive && r.speed > 3 && dist < 25) {
      r.stepT -= dt;
      if (r.stepT <= 0) { r.stepT = 0.36; spatialStep(x, z, dist); }
    }
    drawTag(r);
  }
}

function spatialParams(x, z) {
  const dx = x - local.x, dz = z - local.z;
  const dist = Math.hypot(dx, dz);
  const gain = 1 / (1 + dist / 9);
  // right vector for current yaw = (cos, -sin)
  const pan = dist > 0.1 ? (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / dist : 0;
  return { gain, pan, dist };
}
function spatialStep(x, z) {
  const s = spatialParams(x, z);
  sound.step(0.5 * s.gain, s.pan);
}

// ------------------------------------------------------------------ networking
function connect() {
  const name = ($('name').value || 'Player').trim().slice(0, 16) || 'Player';
  const room = ($('room').value || 'main').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 16) || 'main';
  settings.name = name; saveSettings();
  $('err').textContent = 'Connecting…';
  const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
  ws = new WebSocket(url);
  ws.onopen = () => ws.send(JSON.stringify({ t: 'join', name, room }));
  ws.onmessage = (e) => { try { onMessage(JSON.parse(e.data)); } catch (err) { console.error(err); } };
  ws.onclose = () => {
    const was = connected;
    connected = false; alive = false;
    document.exitPointerLock?.();
    if (was) showMenu('Disconnected from server.');
    else if ($('err').textContent === 'Connecting…') $('err').textContent = 'Could not connect to the server.';
  };
}
const send = (o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };

function resetWorldState() {
  for (const id of [...remotes.keys()]) removeRemote(id);
  names.clear(); pending = []; alive = false; roundOver = false;
  $('killfeed').innerHTML = ''; $('chatlog').innerHTML = ''; $('banner').textContent = '';
}

function onMessage(m) {
  switch (m.t) {
    case 'welcome':
      resetWorldState();
      myId = m.id; killLimit = m.killLimit; connected = true;
      for (const p of m.players) names.set(p.id, p.name);
      $('err').textContent = '';
      history.replaceState(null, '', `?room=${m.room}`);
      $('hud').classList.remove('hidden');
      renderWeapons();
      break;
    case 's': onSnapshot(m); break;
    case 'board': onBoard(m); break;
    case 'respawn':
      Object.assign(local, newState(m.x, m.y, m.z)); local.og = true;
      yaw = m.yaw; pitch = 0; pending = []; alive = true; hp = MAX_HP;
      curW = 0; ammo = WEAPONS.map((w) => w.mag); reloadingUntil = 0; view.reloadT = -1;
      vm.setWeapon(0); view.switchT = 0;
      $('banner').textContent = ''; $('vignette').style.boxShadow = '';
      sound.spawn(); updateHud();
      break;
    case 'dead': {
      alive = false; deathAt = performance.now(); respawnMs = m.ms; fireHeld = false;
      const by = names.get(m.by) || 'someone';
      $('banner').innerHTML = `Killed by ${esc(by)}<small>Respawning…</small>`;
      break;
    }
    case 'dmg': {
      hp = m.hp; updateHud(); sound.hurt();
      $('vignette').style.boxShadow = 'inset 0 0 160px 40px rgba(220,0,0,.55)';
      setTimeout(() => { $('vignette').style.boxShadow = 'inset 0 0 160px 40px rgba(220,0,0,0)'; }, 120);
      showDamageDir(m.a);
      break;
    }
    case 'hit': {
      const hm = $('hitmarker');
      hm.className = m.k ? 'kill' : m.h ? 'head' : '';
      hm.style.opacity = 1;
      clearTimeout(hm._t); hm._t = setTimeout(() => { hm.style.opacity = 0; }, 130);
      sound.hit(m.h);
      if (m.k) sound.kill();
      break;
    }
    case 'shot': onRemoteShot(m); break;
    case 'kill': {
      const kn = names.get(m.k) || '?', vn = names.get(m.v) || '?';
      const d = document.createElement('div');
      if (m.k === myId || m.v === myId) d.className = 'me';
      d.innerHTML = `${esc(kn)} <small>[${WEAPONS[m.w].name}${m.h ? ' · HS' : ''}]</small> ${esc(vn)}`;
      $('killfeed').appendChild(d);
      setTimeout(() => d.remove(), 6000);
      while ($('killfeed').children.length > 6) $('killfeed').firstChild.remove();
      const r = remotes.get(m.v); if (r) r.alive = false;
      break;
    }
    case 'chat': addChat(`${names.get(m.id) || '?'}: ${m.m}`); break;
    case 'sys': addChat(m.m, true); break;
    case 'over': {
      roundOver = true; fireHeld = false;
      $('banner').innerHTML = `${esc(names.get(m.w) || '?')} wins!<small>Next round starting…</small>`;
      $('scoreboard').classList.remove('hidden');
      break;
    }
    case 'newround':
      roundOver = false; $('banner').textContent = ''; $('scoreboard').classList.add('hidden');
      break;
    case 'ping': send({ t: 'pong', n: m.n }); break;
    case 'err':
      $('err').textContent = m.m;
      document.exitPointerLock?.();
      break;
    default: break;
  }
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function addChat(text, sys = false) {
  const d = document.createElement('div');
  d.textContent = text;
  if (sys) d.style.color = '#9fb3c8';
  $('chatlog').appendChild(d);
  setTimeout(() => d.remove(), 12000);
  while ($('chatlog').children.length > 7) $('chatlog').firstChild.remove();
}

function onBoard(m) {
  const present = new Set();
  const rows = [];
  for (const [id, name, k, d, ping] of m.p) {
    names.set(id, name); present.add(id);
    const r = remotes.get(id); if (r) { r.name = name; }
    if (id === myId) rtt = ping;
    rows.push({ id, name, k, d, ping });
  }
  for (const id of [...remotes.keys()]) if (!present.has(id)) removeRemote(id);
  rows.sort((a, b) => b.k - a.k || a.d - b.d);
  const tb = $('scoreboard').querySelector('tbody');
  tb.innerHTML = '';
  for (const r of rows) {
    const tr = document.createElement('tr');
    if (r.id === myId) tr.className = 'me';
    for (const v of [r.name, r.k, r.d, r.ping]) { const td = document.createElement('td'); td.textContent = v; tr.appendChild(td); }
    tb.appendChild(tr);
  }
}

function onSnapshot(m) {
  const t = m.n;
  const off = t - performance.now();
  if (!haveOffset) { serverOffset = off; haveOffset = true; }
  else serverOffset += (off - serverOffset) * 0.05;

  for (const p of m.p) {
    const [id, x, y, z, ry, rp, h, w, og, prot] = p;
    if (id === myId) continue;
    const r = getRemote(id);
    r.alive = h > 0; r.hp = h; r.protect = !!prot;
    if (r.weapon !== w) { r.weapon = w; r.model.setWeapon(w); }
    if (!r.alive && r.buf.length) { const l = r.buf[r.buf.length - 1]; r.buf.push({ ...l, t }); }
    else {
      // teleport (respawn) -> drop interpolation history
      const l = r.buf[r.buf.length - 1];
      if (l && Math.hypot(l.x - x, l.z - z) > 6) r.buf.length = 0;
      r.buf.push({ t, x, y, z, yaw: ry, pitch: rp });
    }
    if (r.buf.length > 30) r.buf.shift();
  }

  // reconcile local prediction
  const me = m.me;
  pending = pending.filter((c) => c.seq > m.ack);
  if (alive) {
    Object.assign(local, { x: me.x, y: me.y, z: me.z, vx: me.vx, vy: me.vy, vz: me.vz, og: !!me.og });
    for (const c of pending) step(local, c);
  }
  if (performance.now() - ammoSyncAt > 250) ammo[curW] = me.a;
  updateHud();
}

function onRemoteShot(m) {
  const r = remotes.get(m.id);
  const o = new THREE.Vector3(m.o[0], m.o[1], m.o[2]);
  let start = o;
  if (r) {
    r.model.root.updateMatrixWorld(true);
    start = r.model.muzzleWorld(new THREE.Vector3());
    r.model.showFlash();
    const s = spatialParams(r.lastX, r.lastZ);
    sound.shot(m.w, Math.min(1, 1.4 * s.gain), s.pan);
  }
  for (const e of m.e) {
    const end = new THREE.Vector3(e[0], e[1], e[2]);
    fx.tracer(start, end);
    fx.burst(end, 0xddddcc, 3, 2);
  }
  if (r) fx.flash(start, 0xffc060, 4, 0.04);
}

function showDamageDir(attackerId) {
  const r = remotes.get(attackerId);
  if (!r) return;
  const dx = r.lastX - local.x, dz = r.lastZ - local.z;
  // clockwise angle on screen from view-forward to the attacker
  const ang = Math.atan2(dx * Math.cos(yaw) - dz * Math.sin(yaw), -dx * Math.sin(yaw) - dz * Math.cos(yaw));
  const el = document.createElement('i');
  el.style.transform = `rotate(${(ang * 180) / Math.PI}deg)`;
  el.style.transformOrigin = '60px 170px';
  $('dmgdir').appendChild(el);
  requestAnimationFrame(() => {
    el.style.opacity = 1;
    setTimeout(() => { el.style.opacity = 0; setTimeout(() => el.remove(), 700); }, 250);
  });
}

// ------------------------------------------------------------------ HUD
function renderWeapons() {
  const c = $('weapons'); c.innerHTML = '';
  WEAPONS.forEach((w, i) => { const s = document.createElement('span'); s.textContent = `${i + 1} ${w.name}`; s.dataset.i = i; c.appendChild(s); });
}
function updateHud() {
  $('hpnum').textContent = Math.max(0, Math.ceil(hp));
  const hb = $('hpbar').firstChild;
  hb.style.width = `${Math.max(0, hp)}%`;
  hb.style.background = hp > 40 ? '' : 'linear-gradient(90deg,#ff3b30,#ff7a1a)';
  const w = WEAPONS[curW];
  const reloading = performance.now() < reloadingUntil;
  $('ammocur').textContent = reloading ? '···' : ammo[curW];
  $('ammomax').textContent = ` / ${w.mag}`;
  for (const s of $('weapons').children) s.classList.toggle('on', Number(s.dataset.i) === curW);
}

function showMenu(err = '') {
  paused = true;
  $('overlay').classList.remove('hidden');
  const inGame = connected;
  $('menu').classList.toggle('hidden', inGame);
  $('pause').classList.toggle('hidden', !inGame);
  if (err) $('err').textContent = err;
  if (!inGame) $('hud').classList.add('hidden');
}

// ------------------------------------------------------------------ input
function lock() {
  sound.init();
  canvas.requestPointerLock?.();
}
document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  if (locked) { paused = false; $('overlay').classList.add('hidden'); }
  else { paused = true; fireHeld = false; zoomHeld = false; keys.clear(); if (!typing) showMenu(); }
});

$('play').onclick = () => { lock(); sound.init(); if (!ws || ws.readyState > 1) connect(); else if (connected) { /* already */ } };
$('resume').onclick = () => lock();
$('leave').onclick = () => { connected = false; alive = false; ws?.close(); resetWorldState(); showMenu(); };
$('private').onclick = () => {
  const a = 'abcdefghjkmnpqrstuvwxyz23456789';
  let s = ''; for (let i = 0; i < 6; i++) s += a[(Math.random() * a.length) | 0];
  $('room').value = s;
};
$('copy').onclick = async () => {
  const room = ($('room').value || 'main').toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const link = `${location.origin}/?room=${room}`;
  try { await navigator.clipboard.writeText(link); $('err').style.color = '#6be08a'; $('err').textContent = 'Invite link copied: ' + link; }
  catch { $('err').textContent = link; }
};
// when game connects, wait for welcome then pointer lock is already requested on Play click
$('sens').oninput = (e) => { settings.sens = Number(e.target.value); saveSettings(); };
$('scale').oninput = (e) => { settings.scale = Number(e.target.value); saveSettings(); applyScale(); resize(); };
$('fov').oninput = (e) => { settings.fov = Number(e.target.value); saveSettings(); };
$('vol').oninput = (e) => { settings.vol = Number(e.target.value); sound.setVolume(settings.vol / 100); saveSettings(); };
$('shadows').onchange = (e) => {
  settings.shadows = e.target.checked; saveSettings();
  world.setShadows(settings.shadows);
  for (const r of remotes.values()) r.model.setShadows(settings.shadows);
  renderer.shadowMap.needsUpdate = true;
  scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
};
for (const id of ['name', 'room']) $(id).addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') $('play').click(); });

document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas || !alive) return;
  const zf = view.zoom > 0.5 ? 1 / WEAPONS[curW].zoom : 1;
  const s = settings.sens * 0.00033 * zf;
  yaw -= e.movementX * s;
  pitch -= e.movementY * s;
  pitch = Math.max(-1.5, Math.min(1.5, pitch));
});
document.addEventListener('mousedown', (e) => {
  if (document.pointerLockElement !== canvas) return;
  if (e.button === 0) { fireHeld = true; fireEdge = true; }
  if (e.button === 2) zoomHeld = true;
});
document.addEventListener('mouseup', (e) => {
  if (e.button === 0) fireHeld = false;
  if (e.button === 2) zoomHeld = false;
});
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('wheel', (e) => {
  if (document.pointerLockElement !== canvas || !alive) return;
  switchWeapon((curW + (e.deltaY > 0 ? 1 : -1) + WEAPONS.length) % WEAPONS.length);
}, { passive: true });

document.addEventListener('keydown', (e) => {
  if (typing) {
    if (e.key === 'Enter') {
      const v = $('chatinput').value.trim();
      if (v) send({ t: 'chat', m: v });
      closeChat();
    } else if (e.key === 'Escape') closeChat();
    e.stopPropagation();
    return;
  }
  if (document.pointerLockElement !== canvas) return;
  if (e.code === 'Tab') { e.preventDefault(); $('scoreboard').classList.remove('hidden'); return; }
  if (e.code === 'Enter') { e.preventDefault(); openChat(); return; }
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === 'KeyR') reload();
  if (e.code === 'Digit1') switchWeapon(0);
  if (e.code === 'Digit2') switchWeapon(1);
  if (e.code === 'Digit3') switchWeapon(2);
  if (e.code === 'Space') e.preventDefault();
});
document.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  if (e.code === 'Tab') { e.preventDefault(); if (!roundOver) $('scoreboard').classList.add('hidden'); }
});
window.addEventListener('blur', () => { keys.clear(); fireHeld = false; zoomHeld = false; });

function openChat() {
  typing = true; keys.clear(); fireHeld = false;
  $('chatinput').classList.remove('hidden'); $('chatinput').value = ''; $('chatinput').focus();
}
function closeChat() {
  typing = false;
  $('chatinput').classList.add('hidden'); $('chatinput').blur();
}

// ------------------------------------------------------------------ weapons
function switchWeapon(i) {
  if (!alive || i === curW || roundOver) return;
  curW = i;
  vm.setWeapon(i);
  view.switchT = 0; view.reloadT = -1; reloadingUntil = 0;
  send({ t: 'w', i });
  sound.switch();
  updateHud();
}
function reload() {
  const w = WEAPONS[curW];
  if (!alive || performance.now() < reloadingUntil || ammo[curW] >= w.mag) return;
  startReloadLocal();
  send({ t: 'r' });
}
function startReloadLocal() {
  const w = WEAPONS[curW];
  const t = performance.now();
  reloadingUntil = t + w.reload * 1000;
  view.reloadT = 0;
  sound.reload(w.reload);
  const wi = curW;
  setTimeout(() => { if (curW === wi && performance.now() >= reloadingUntil - 20) { ammo[wi] = w.mag; ammoSyncAt = 0; updateHud(); } }, w.reload * 1000 + 30);
}

function fire() {
  const t = performance.now();
  const w = WEAPONS[curW];
  if (!alive || roundOver || t < nextFireLocal || t < reloadingUntil) return;
  if (ammo[curW] <= 0) { sound.empty(); nextFireLocal = t + 250; reload(); return; }
  ammo[curW]--; ammoSyncAt = t;
  nextFireLocal = t + w.rate * 1000;
  send({ t: 'f', yaw, pitch });
  sound.shot(curW, 0.9, 0);
  view.recoil = Math.min(1.5, view.recoil + (curW === 0 ? 0.35 : curW === 1 ? 1.0 : 1.3));
  view.flash = 0.05;
  pitch += (curW === 0 ? 0.0045 : curW === 1 ? 0.03 : 0.04) * (view.zoom > 0.5 ? 0.5 : 1);
  yaw += (Math.random() - 0.5) * (curW === 0 ? 0.003 : 0.006);

  // local tracer + impact against the map (players are resolved by the server)
  const eye = [local.x, local.y + PLAYER.eye, local.z];
  const dir = lookDir(yaw, pitch);
  const n = w.pellets;
  for (let i = 0; i < n; i++) {
    const sp = w.spread * (curW === 2 && view.zoom < 0.5 ? 25 : 1);
    const d = lookDir(yaw + (Math.random() - 0.5) * 2 * sp, pitch + (Math.random() - 0.5) * 2 * sp);
    const dist = castMap(eye[0], eye[1], eye[2], d[0], d[1], d[2], Math.min(w.range, 120));
    const end = new THREE.Vector3(eye[0] + d[0] * dist, eye[1] + d[1] * dist, eye[2] + d[2] * dist);
    // tracers start slightly in front of the camera so they are visible
    const from = new THREE.Vector3(eye[0] + dir[0] * 0.6, eye[1] + dir[1] * 0.6 - 0.12, eye[2] + dir[2] * 0.6).add(
      new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)).multiplyScalar(0.18));
    if (dist < 120) fx.burst(end, 0xddddcc, 4, 2.5);
    fx.tracer(from, end);
  }
  if (ammo[curW] <= 0) startReloadLocal();
}

// ------------------------------------------------------------------ main loop
let acc = 0;
let last = performance.now();

function frame(nowMs) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (nowMs - last) / 1000);
  last = nowMs;
  fpsFrames++;
  if (nowMs - fpsLast > 500) { fps = Math.round(fpsFrames * 1000 / (nowMs - fpsLast)); fpsFrames = 0; fpsLast = nowMs; $('stats').textContent = `${fps} fps · ${rtt} ms`; }

  if (connected) {
    // fixed-step simulation + prediction
    acc = Math.min(acc + dt, 0.25);
    const cmds = [];
    while (acc >= DT) {
      acc -= DT;
      if (!alive) continue;
      const active = !paused && !typing;
      const f = active ? (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0) : 0;
      const s = active ? (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0) : 0;
      const j = active && keys.has('Space');
      const wasGround = local.og;
      const cmd = { seq: ++seq, f, s, j, yaw, pitch };
      step(local, cmd);
      if (j && wasGround && !local.og) sound.jump();
      pending.push(cmd);
      cmds.push([cmd.seq, f, s, j ? 1 : 0, Math.round(yaw * 1e4) / 1e4, Math.round(pitch * 1e4) / 1e4]);
    }
    if (pending.length > 180) pending.splice(0, pending.length - 180);
    if (cmds.length) send({ t: 'c', c: cmds });

    if (alive && !paused && !typing) {
      if (fireHeld && (WEAPONS[curW].auto || fireEdge)) fire();
      fireEdge = false;
    }

    // footsteps
    const sp = Math.hypot(local.vx, local.vz);
    if (alive && local.og && sp > 2.5) {
      stepTimer -= dt;
      if (stepTimer <= 0) { stepTimer = 0.38; sound.step(0.3, 0); }
    }
    view.bobAmt += ((local.og ? Math.min(1, sp / 6) : 0) - view.bobAmt) * Math.min(1, dt * 10);
    view.bob += dt * sp * 1.9;
  }

  updateRemotes(dt);
  fx.update(dt);
  updateView(dt);

  // death timer banner
  if (!alive && connected && !roundOver && respawnMs) {
    const left = Math.max(0, respawnMs - (performance.now() - deathAt));
    const b = $('banner').querySelector('small');
    if (b) b.textContent = `Respawning in ${(left / 1000).toFixed(1)}s`;
  }

  // render
  world.sky.position.copy(camera.position);
  renderer.clear();
  renderer.render(scene, camera);
  renderer.clearDepth();
  if (alive && view.zoom < 0.85) renderer.render(vmScene, vmCam);
}

function updateView(dt) {
  const w = WEAPONS[curW];
  // camera
  let eyeY = local.y + PLAYER.eye;
  let roll = 0;
  if (!alive && connected) {
    const k = Math.min(1, (performance.now() - deathAt) / 600);
    eyeY = local.y + PLAYER.eye - k * 1.2;
    roll = k * 0.6;
  }
  camera.position.set(local.x, eyeY, local.z);
  camera.rotation.set(pitch, yaw, roll, 'YXZ');

  // zoom
  const wantZoom = alive && zoomHeld && !paused ? 1 : 0;
  view.zoom += (wantZoom - view.zoom) * Math.min(1, dt * 14);
  const zf = 1 + (w.zoom - 1) * view.zoom;
  const fov = settings.fov / zf;
  if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
  document.body.classList.toggle('scoped', curW === 2 && view.zoom > 0.85);
  $('crosshair').style.opacity = view.zoom > 0.5 && curW !== 0 ? 0 : 1;

  // viewmodel animation
  view.recoil = Math.max(0, view.recoil - dt * 7);
  view.switchT = Math.min(1, view.switchT + dt * 4);
  if (view.reloadT >= 0) { view.reloadT += dt / w.reload; if (view.reloadT >= 1) view.reloadT = -1; }
  const bobX = Math.sin(view.bob) * 0.012 * view.bobAmt;
  const bobY = Math.abs(Math.cos(view.bob)) * 0.014 * view.bobAmt;
  const sw = 1 - Math.pow(view.switchT, 0.6);
  let rx = view.recoil * 0.05, ry = 0, rz = 0;
  let py = -0.2 + bobY - sw * 0.3, pz = -0.34 + view.recoil * 0.05;
  let px = 0.17 + bobX;
  if (view.reloadT >= 0) {
    const k = Math.sin(view.reloadT * Math.PI);
    py -= k * 0.22; rx -= k * 0.7; rz += k * 0.35;
  }
  px += (0 - px) * view.zoom * 0.95;
  py += (-0.115 - py) * view.zoom * 0.5;
  vm.root.position.set(px, py, pz);
  vm.root.rotation.set(rx, ry, rz);
  if (view.flash > 0) {
    view.flash -= dt;
    const m = vm.guns[curW].muzzle.position;
    vm.flash.position.set(m.x, m.y, m.z - 0.05);
    vm.flash.rotation.z = Math.random() * 6;
    vm.flash.visible = view.flash > 0;
  } else vm.flash.visible = false;
}

requestAnimationFrame(frame);
showMenu();
// expose a tiny hook for automated smoke tests
window.__coj = { get state() { return { connected, alive, hp, x: local.x, z: local.z, remotes: remotes.size }; } };
