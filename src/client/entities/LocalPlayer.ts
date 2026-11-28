import type { CmdTuple, MeState, ServerMsgOf } from '@shared/protocol';
import { MAX_HP, STANCE } from '@shared/constants';
import { LETHALS } from '@shared/equipment';
import type { StreakId } from '@shared/streaks';
import { clamp } from '@shared/math';
import { effectiveStats, sanitizeLoadout, speedMult, DEFAULT_CLASSES, type Loadout } from '@shared/loadout';
import { newMoveState, stepMove, type MoveCmd } from '@shared/sim';
import type { WeaponDef } from '@shared/weapons';
import type { Arena } from '../core/Arena';

interface PendingCmd extends MoveCmd { seq: number }

/** The local player: client-side prediction + server reconciliation, plus equipment state. */
export class LocalPlayer {
  readonly move = newMoveState();
  yaw = 0;
  pitch = 0;
  alive = false;
  hp = MAX_HP;
  maxHp = MAX_HP;
  loadout: Loadout = sanitizeLoadout(DEFAULT_CLASSES[0]);
  stats: [WeaponDef, WeaponDef] = [effectiveStats('raider', [], []), effectiveStats('p45', [], [])];
  slot: 0 | 1 = 0;
  mag: [number, number] = [0, 0];
  res: [number, number] = [0, 0];
  grenades = 0;
  /** Smoothed eye height above the feet, and smoothed lean (-1..1), for the camera. */
  eyeH: number = STANCE.stand.eye;
  leanAmt = 0;
  /** Kills without dying, and the manual streaks you are holding (both come from the server). */
  streakKills = 0;
  ready: StreakId[] = [];
  /** Flinch from being hit: a view punch that settles by itself (visual and real aim). */
  flinch = { yaw: 0, pitch: 0 };

  private seq = 0;
  private pending: PendingCmd[] = [];
  /** Visual offset that hides small server corrections (decays to zero) so the view never visibly snaps. */
  readonly visual = { x: 0, y: 0, z: 0 };

  constructor(private readonly arena: Arena) {}

  get weapon(): WeaponDef { return this.stats[this.slot]; }
  get speed(): number { return Math.hypot(this.move.vx, this.move.vz); }

  applyRespawn(m: ServerMsgOf<'respawn'>): void {
    Object.assign(this.move, newMoveState(m.x, m.y, m.z));
    this.move.og = true;
    this.move.spd = m.spd;
    this.yaw = m.yaw;
    this.pitch = 0;
    this.flinch.yaw = this.flinch.pitch = 0;
    this.pending = [];
    this.resetVisual();
    this.alive = true;
    this.maxHp = m.mh;
    this.hp = m.mh;
    this.loadout = m.loadout;
    this.stats = [effectiveStats(m.loadout.primary, m.loadout.att, m.loadout.perks), effectiveStats(m.loadout.secondary, [], m.loadout.perks)];
    this.slot = 0;
    this.mag = [this.stats[0].mag, this.stats[1].mag];
    this.res = [this.stats[0].reserve, this.stats[1].reserve];
    this.grenades = LETHALS[m.loadout.lethal].count;
  }

  look(dx: number, dy: number, sensitivity: number, zoomFactor: number): void {
    const s = sensitivity * 0.00033 * zoomFactor;
    this.yaw -= dx * s;
    this.pitch = clamp(this.pitch - dy * s, -1.5, 1.5);
  }

  /** Getting shot knocks your aim a little (more for big hits); it springs back over a fraction of a second. */
  addFlinch(damage: number): void {
    const k = Math.min(1, damage / 45) * 0.045;
    this.flinch.pitch += k * (0.6 + Math.random() * 0.4);
    this.flinch.yaw += (Math.random() - 0.5) * k * 1.2;
    this.pitch = clamp(this.pitch + this.flinch.pitch * 0.5, -1.5, 1.5);
    this.yaw += this.flinch.yaw * 0.5;
  }
  /** Per-frame flinch recovery (the visual part). */
  recoverFlinch(dt: number): void {
    const k = Math.exp(-dt * 9);
    this.flinch.yaw *= k; this.flinch.pitch *= k;
  }

  get sprinting(): boolean { return this.move.spr; }
  get sliding(): boolean { return this.move.sld > 0; }
  get mantling(): boolean { return this.move.mt > 0; }

  setSlot(slot: 0 | 1): void {
    this.slot = slot;
    this.move.spd = speedMult(this.weapon, this.loadout.perks);
  }

  /** One fixed 60 Hz step of prediction. Returns the command to send to the server. */
  stepFixed(f: number, s: number, j: boolean, c = false, l: -1 | 0 | 1 = 0, sp = false): { cmd: CmdTuple; jumped: boolean; slid: boolean; mantled: boolean } {
    const wasGround = this.move.og, wasSliding = this.move.sld > 0, wasMantling = this.move.mt > 0;
    const cmd: PendingCmd = { seq: ++this.seq, f, s, j, yaw: this.yaw, c, l, sp };
    stepMove(this.move, cmd, this.arena.map);
    this.pending.push({ ...cmd });
    if (this.pending.length > 180) this.pending.splice(0, this.pending.length - 180);
    return {
      cmd: [cmd.seq, f, s, j ? 1 : 0, Math.round(this.yaw * 1e4) / 1e4, Math.round(this.pitch * 1e4) / 1e4, c ? 1 : 0, l, sp ? 1 : 0],
      jumped: j && wasGround && !this.move.og && this.move.mt <= 0,
      slid: !wasSliding && this.move.sld > 0,
      mantled: !wasMantling && this.move.mt > 0,
    };
  }

  /** Snap to the server's authoritative state, then replay commands it hasn't processed yet. */
  reconcile(me: MeState, ack: number): void {
    this.pending = this.pending.filter((c) => c.seq > ack);
    if (!this.alive) return;
    const px = this.move.x, py = this.move.y, pz = this.move.z;
    Object.assign(this.move, {
      x: me.x, y: me.y, z: me.z, vx: me.vx, vy: me.vy, vz: me.vz, og: !!me.og, cr: !!me.crh, ln: me.ln,
      st: me.st, spr: !!me.spr, sld: me.sld, pc: !!me.pc, mt: me.mt, my: me.my, mv: me.mv, mx: me.mx, mz: me.mz,
    });
    for (const c of this.pending) stepMove(this.move, c, this.arena.map);
    const ex = px - this.move.x, ey = py - this.move.y, ez = pz - this.move.z;
    if (Math.hypot(ex, ey, ez) > 2.5) { this.visual.x = this.visual.y = this.visual.z = 0; return; } // teleport: don't smooth
    this.visual.x += ex; this.visual.y += ey; this.visual.z += ez;
  }

  /** Decay the visual correction offset. */
  smooth(dt: number): void {
    // eye height and lean ease towards their targets so stance changes are smooth, not instant
    const k2 = 1 - Math.exp(-dt * 14);
    this.eyeH += ((this.move.cr ? (this.move.sld > 0 ? STANCE.crouch.eye - 0.15 : STANCE.crouch.eye) : STANCE.stand.eye) - this.eyeH) * k2;
    this.leanAmt += (this.move.ln - this.leanAmt) * k2;
    const k = Math.exp(-dt * 9);
    this.visual.x *= k; this.visual.y *= k; this.visual.z *= k;
  }

  /** Respawn/teleport: forget any smoothing. */
  resetVisual(): void { this.visual.x = this.visual.y = this.visual.z = 0; }
}
