import * as THREE from 'three';
import type { PlayerSnap } from '@shared/protocol';
import { castMap } from '@shared/sim';
import type { TeamId } from '@shared/teams';
import type { Roster } from '../core/Roster';
import type { Arena } from '../core/Arena';
import { RemotePlayer } from './RemotePlayer';

/** All other players in the match. */
export class RemotePlayers {
  readonly byId = new Map<number, RemotePlayer>();
  shadows = true;

  constructor(private readonly scene: THREE.Scene, private readonly roster: Roster, private readonly arena: Arena) {}

  get(id: number): RemotePlayer | undefined { return this.byId.get(id); }
  [Symbol.iterator](): IterableIterator<RemotePlayer> { return this.byId.values(); }

  applySnapshot(list: PlayerSnap[], serverTime: number, myId: number): void {
    const present = new Set<number>();
    for (const [id, x, y, z, yaw, pitch, hp, wid, og, , team, ghost, sil, cr, ln, spr, rl, sld, mt] of list) {
      if (id === myId) continue;
      present.add(id);
      let r = this.byId.get(id);
      if (!r) {
        r = new RemotePlayer(id, this.roster.nameOf(id), team as TeamId, this.shadows);
        r.tag.setThroughWalls(team === this.roster.myTeam);
        this.scene.add(r.model.root);
        this.byId.set(id, r);
      }
      if (r.culled) { r.culled = false; r.resetBuffer(); }
      r.alive = hp > 0;
      r.hp = hp;
      r.ghost = ghost === 1;
      r.silenced = sil === 1;
      r.crouched = cr === 1;
      r.lean = ln ?? 0;
      r.sprinting = spr === 1;
      r.reloading = rl === 1;
      r.sliding = sld === 1;
      r.mantling = mt === 1;
      r.onGround = og === 1;
      if (r.weapon !== wid || !r.hasWeapon) { r.setWeapon(wid); r.hasWeapon = true; }
      const look = this.roster.players.get(id);
      if (look) r.setAppearance(look.cos, look.camo);
      if (!r.alive) r.hold(serverTime);
      else r.push({ t: serverTime, x, y, z, yaw, pitch });
    }
    // the server only sends enemies we can see: anyone missing is hidden until they show up again
    for (const [id, r] of this.byId) if (!present.has(id)) r.culled = true;
  }

  /** Drop players who left the match. */
  prune(): void {
    for (const [id, r] of this.byId) {
      if (!this.roster.players.has(id)) { r.dispose(this.scene); this.byId.delete(id); }
    }
  }

  update(dt: number, renderT: number, cam: { x: number; y: number; z: number; dir: [number, number, number] }, onStep: (x: number, z: number, dist: number, sprint: boolean) => void): void {
    for (const r of this.byId.values()) {
      r.name = this.roster.nameOf(r.id);
      r.update(dt, renderT, onStep, cam.x, cam.z);
      const friendly = r.team === this.roster.myTeam;
      r.tag.sprite.visible = r.alive && !r.culled && (friendly ? true : this.isAimedAt(r, cam));
      if (r.tag.sprite.visible) r.tag.draw(r.name, r.hp);
    }
  }

  /** Enemy names only appear while you look straight at them (and can see them). */
  private isAimedAt(r: RemotePlayer, cam: { x: number; y: number; z: number; dir: [number, number, number] }): boolean {
    const dx = r.x - cam.x, dy = r.y + 1.7 - cam.y, dz = r.z - cam.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > 70 || dist < 0.5) return false;
    if ((dx * cam.dir[0] + dy * cam.dir[1] + dz * cam.dir[2]) / dist < 0.9975) return false;
    return castMap(this.arena.map, cam.x, cam.y, cam.z, dx / dist, dy / dist, dz / dist, dist) >= dist - 0.5;
  }

  setShadows(on: boolean): void { this.shadows = on; for (const r of this.byId.values()) r.model.setShadows(on); }

  clear(): void { for (const r of this.byId.values()) r.dispose(this.scene); this.byId.clear(); }
}
