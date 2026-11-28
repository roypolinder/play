import * as THREE from 'three';
import type { ServerMsgOf } from '@shared/protocol';
import { SND } from '@shared/snd';
import { TEAMS } from '@shared/teams';
import type { Roster } from '../core/Roster';
import type { Sound } from '../audio/Sound';
import { spatial } from '../audio/spatial';
import { codeLabel } from '../input/bindings';
import type { Input } from '../input/Input';
import type { Connection } from '../net/Connection';
import { $, el, show } from './dom';

type SndMsg = ServerMsgOf<'snd'>;
const fmt = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/** A small bomb: dark case, a keypad and a red light that blinks faster as the fuse runs down. */
function bombMesh(): { root: THREE.Group; light: THREE.Mesh } {
  const root = new THREE.Group();
  const caseM = new THREE.MeshStandardMaterial({ color: 0x2b2e26, roughness: 0.7, metalness: 0.3 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.28), caseM);
  body.position.y = 0.08; body.castShadow = true;
  const pad = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, 0.12), new THREE.MeshStandardMaterial({ color: 0x9aa39a, roughness: 0.5 }));
  pad.position.set(-0.08, 0.17, 0);
  const wires = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.012, 6, 12), new THREE.MeshStandardMaterial({ color: 0xc0392b }));
  wires.position.set(0.12, 0.17, 0); wires.rotation.x = Math.PI / 2;
  const light = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2020 }));
  light.position.set(0.12, 0.19, 0.08);
  root.add(body, pad, wires, light);
  return { root, light };
}

/** Search & Destroy on the client: HUD, hints, plant/defuse bar, site markers, the bomb in the world and its beeping. */
export class SndView {
  private st: SndMsg | null = null;
  private at = 0;
  private readonly bomb = bombMesh();
  private readonly drop = bombMesh();
  private lastUse = false;
  private nextBeep = 0;
  private readonly siteEls: HTMLElement[] = [];
  private readonly v = new THREE.Vector3();
  active = false;

  constructor(scene: THREE.Scene, private readonly roster: Roster, private readonly net: Connection, private readonly input: Input, private readonly sound: Sound) {
    this.bomb.root.visible = false; this.drop.root.visible = false;
    scene.add(this.bomb.root, this.drop.root);
    net.on('snd', (m) => { this.st = m; this.at = performance.now(); this.active = true; });
    net.on('sndend', (m) => {
      const won = m.win === this.roster.myTeam;
      const why = { elim: m.win === this.st?.atk ? 'Defenders eliminated' : 'Attackers eliminated', time: 'Time ran out', bomb: 'The bomb exploded', defuse: 'The bomb was defused' }[m.why];
      const el2 = $('sndend');
      el2.innerHTML = `<b style="color:${won ? '#6dff9a' : '#ff6a5a'}">ROUND ${won ? 'WON' : 'LOST'}</b><small>${why} · ${m.score[this.roster.myTeam]} - ${m.score[1 - this.roster.myTeam]}</small>`;
      show(el2, true);
      window.setTimeout(() => show(el2, false), SND.postMs - 500);
      if (won) this.sound.kill(); else this.sound.hurt();
    });
  }

  reset(): void {
    this.st = null; this.active = false;
    this.bomb.root.visible = false; this.drop.root.visible = false;
    for (const e of this.siteEls) e.remove();
    this.siteEls.length = 0;
    show($('sndbar'), false); show($('sndhint'), false); show($('sndprog'), false); show($('sndend'), false);
    if (this.lastUse) { this.lastUse = false; this.net.send({ t: 'act', on: 0 }); }
  }

  /** Sites for the minimap (drawn like capture points: A, B). */
  get sites(): { x: number; z: number; owner: number }[] { return this.st ? this.st.sites.map((s) => ({ x: s.x, z: s.z, owner: -1 })) : []; }

  update(dt: number, me: { id: number; alive: boolean; x: number; y: number; z: number; yaw: number }, camera: THREE.Camera): void {
    const s = this.st;
    if (!s) return;
    const now = performance.now();
    const left = s.left - (now - this.at);
    const atk = this.roster.myTeam === s.atk;

    // tell the server while "use" is held
    const use = this.input.use && me.alive;
    if (use !== this.lastUse) { this.lastUse = use; this.net.send({ t: 'act', on: use ? 1 : 0 }); }

    // top bar
    const bar = $('sndbar');
    show(bar, true);
    const side = atk ? 'ATTACK' : 'DEFEND';
    bar.innerHTML = s.bomb
      ? `<span>ROUND ${s.r} · ${side}</span><b class="planted">BOMB PLANTED ${s.bomb.s} · ${fmt(left)}</b>`
      : `<span>ROUND ${s.r} · ${side}</span><b>${s.ph === 'post' ? 'NEXT ROUND ' : ''}${fmt(left)}</b>`;
    bar.style.borderColor = TEAMS[this.roster.myTeam].css;

    // hints and progress
    const key = codeLabel(this.input.binds.use[0] || this.input.binds.use[1]);
    let hint = '';
    const inSite = s.sites.find((q) => Math.hypot(me.x - q.x, me.z - q.z) < q.r);
    if (me.alive && s.ph === 'live') {
      if (s.carrier === me.id) hint = inSite ? `Hold ${key} to plant the bomb at ${inSite.name}` : 'You have the bomb: go to A or B';
      else if (atk && s.drop && !s.bomb) hint = 'The bomb was dropped: pick it up';
      else if (!atk && s.bomb) hint = Math.hypot(me.x - s.bomb.p[0], me.z - s.bomb.p[2]) < SND.useRange ? `Hold ${key} to defuse` : `Defuse the bomb at ${s.bomb.s}!`;
    } else if (!me.alive && s.ph === 'live') hint = 'Eliminated: you are back next round';
    const h = $('sndhint');
    show(h, hint !== '');
    if (hint) h.textContent = hint;
    const pr = $('sndprog');
    show(pr, !!s.prog);
    if (s.prog) {
      const extra = (now - this.at) / 1000 / (s.prog.k === 'plant' ? SND.plantS : SND.defuseS);
      (pr.firstElementChild as HTMLElement).style.width = `${Math.min(100, (s.prog.v + (use || s.prog.id !== me.id ? extra : 0)) * 100)}%`;
      (pr.lastElementChild as HTMLElement).textContent = s.prog.k === 'plant' ? `PLANTING${s.prog.id === me.id ? '' : ` · ${this.roster.nameOf(s.prog.id)}`}` : `DEFUSING${s.prog.id === me.id ? '' : ` · ${this.roster.nameOf(s.prog.id)}`}`;
    }

    // site markers
    const w = window.innerWidth, hh = window.innerHeight, box = $('markers');
    s.sites.forEach((site, i) => {
      let e = this.siteEls[i];
      if (!e) { e = el('div', 'mk site'); e.append(el('i'), el('b', '', site.name), el('small')); box.appendChild(e); this.siteEls[i] = e; }
      const planted = s.bomb?.s === site.name;
      e.classList.toggle('planted', planted);
      this.v.set(site.x, 2.2, site.z).project(camera);
      const behind = this.v.z > 1;
      let sx = (this.v.x * 0.5 + 0.5) * w, sy = (-this.v.y * 0.5 + 0.5) * hh;
      if (behind) { sx = w - sx; sy = hh - 40; }
      sx = Math.max(24, Math.min(w - 24, sx)); sy = Math.max(24, Math.min(hh - 24, sy));
      e.style.transform = `translate(${sx | 0}px,${sy | 0}px)`;
      (e.lastElementChild as HTMLElement).textContent = `${Math.round(Math.hypot(site.x - me.x, site.z - me.z))} m`;
    });

    // the bomb: planted (everyone) and dropped (attackers only)
    this.bomb.root.visible = !!s.bomb;
    if (s.bomb) {
      this.bomb.root.position.set(s.bomb.p[0], s.bomb.p[1], s.bomb.p[2]);
      const bl = s.bomb.left - (now - this.at);
      const period = Math.max(0.12, Math.min(1, bl / SND.bombMs) * 1.0);
      (this.bomb.light.material as THREE.MeshBasicMaterial).color.setHex((now / 1000) % period < 0.06 ? 0xff3030 : 0x401010);
      if (s.ph === 'live' && now >= this.nextBeep) {
        this.nextBeep = now + period * 1000;
        const sp = spatial(s.bomb.p[0], s.bomb.p[2], { x: me.x, z: me.z, yaw: me.yaw });
        this.sound.beep(Math.min(1, sp.gain * 1.6 + 0.08), sp.pan);
      }
    }
    this.drop.root.visible = !!s.drop && !s.bomb;
    if (s.drop) {
      this.drop.root.position.set(s.drop[0], s.drop[1], s.drop[2]);
      this.drop.root.rotation.y += dt;
    }
  }
}
