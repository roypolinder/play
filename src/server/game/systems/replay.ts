/**
 * Server-side recorder for kill cams and the play of the game. The server sees everyone (the client only receives the
 * enemies it can see), so replays are cut from here: the last ~10 s of positions, shots, kills and explosions.
 */
import type { RecPlayer, ReplayClip, Vec3 } from '@shared/protocol';
import { r2 } from '@shared/math';
import type { Room } from '../Room';

const KEEP_MS = 10_000;

interface Frame { t: number; p: RecPlayer[] }

export class Recorder {
  private frames: Frame[] = [];
  private shots: { t: number; id: number; o: Vec3; e: Vec3[] }[] = [];
  private kills: { t: number; k: number; v: number; h: 0 | 1 }[] = [];
  private booms: { t: number; x: number; y: number; z: number }[] = [];

  /** Called every server tick. */
  record(room: Room, now: number): void {
    const p: RecPlayer[] = [];
    for (const q of room.players.values()) {
      if (q.detachedAt) continue;
      p.push([q.id, r2(q.x), r2(q.y), r2(q.z), r2(q.yaw), r2(q.pitch), q.alive ? 1 : 0, q.cr ? 1 : 0, q.ln as -1 | 0 | 1, q.weapon.id, q.spr ? 1 : 0, q.reloading ? 1 : 0]);
    }
    this.frames.push({ t: now, p });
    const cut = now - KEEP_MS;
    while (this.frames.length && (this.frames[0] as Frame).t < cut) this.frames.shift();
    while (this.shots.length && (this.shots[0] as { t: number }).t < cut) this.shots.shift();
    while (this.kills.length && (this.kills[0] as { t: number }).t < cut) this.kills.shift();
    while (this.booms.length && (this.booms[0] as { t: number }).t < cut) this.booms.shift();
  }

  shot(t: number, id: number, o: Vec3, e: Vec3[]): void { this.shots.push({ t, id, o, e }); }
  kill(t: number, k: number, v: number, head: boolean): void { this.kills.push({ t, k, v, h: head ? 1 : 0 }); }
  boom(t: number, x: number, y: number, z: number): void { this.booms.push({ t, x: r2(x), y: r2(y), z: r2(z) }); }

  clear(): void { this.frames = []; this.shots = []; this.kills = []; this.booms = []; }

  /**
   * Cut a clip from `from` to `to` (server ms). `only`: restrict to these players (a kill cam must not reveal other
   * enemies). `hz`: frame rate of the clip.
   */
  clip(room: Room, from: number, to: number, subject: number, only: Set<number> | null, hz = 20): ReplayClip | null {
    const frames = this.frames.filter((f) => f.t >= from && f.t <= to);
    if (frames.length < 4) return null;
    const t0 = (frames[0] as Frame).t;
    const step = 1000 / hz;
    const out: ReplayClip['frames'] = [];
    let next = t0;
    for (const f of frames) {
      if (f.t + 1 < next) continue;
      next = f.t + step;
      out.push([f.t - t0, only ? f.p.filter((q) => only.has(q[0])) : f.p]);
    }
    const ids = new Set<number>();
    for (const [, ps] of out) for (const q of ps) ids.add(q[0]);
    const inClip = (t: number) => t >= t0 && t <= to;
    const cast: ReplayClip['cast'] = [];
    for (const id of ids) {
      const q = room.players.get(id);
      if (q) cast.push([id, q.name, q.team, q.cos, q.loadout.camo]);
    }
    return {
      subject, len: Math.round(to - t0), frames: out,
      shots: this.shots.filter((s) => inClip(s.t) && (!only || only.has(s.id))).map((s) => [s.t - t0, s.id, s.o, s.e]),
      kills: this.kills.filter((k) => inClip(k.t) && (!only || (only.has(k.k) && only.has(k.v)))).map((k) => [k.t - t0, k.k, k.v, k.h]),
      booms: this.booms.filter((b) => inClip(b.t)).map((b) => [b.t - t0, b.x, b.y, b.z]),
      cast,
    };
  }
}

/** Highlight score of a run of kills: more kills close together, headshots and long shots count extra. */
export function highlightScore(kills: { head: boolean }[], longest: number): number {
  return kills.length * 100 + kills.filter((k) => k.head).length * 30 + Math.min(60, longest);
}

export const highlightTitle = (n: number, heads: number): string =>
  n >= 5 ? 'RAMPAGE' : n === 4 ? 'QUAD KILL' : n === 3 ? 'TRIPLE KILL' : n === 2 ? 'DOUBLE KILL' : heads ? 'HEADSHOT' : 'ELIMINATION';
