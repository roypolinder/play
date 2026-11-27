import * as THREE from 'three';
import { stepGrenade, type GrenadeState } from '@shared/sim';
import type { Arena } from '../core/Arena';

interface Live { mesh: THREE.Mesh; g: GrenadeState }

/** Visual copies of server grenades, simulated locally with the shared physics. */
export class Grenades {
  private readonly live = new Map<number, Live>();
  private readonly geo = new THREE.SphereGeometry(0.1, 10, 8);
  private readonly mat = new THREE.MeshStandardMaterial({ color: 0x3b4a3a, roughness: 0.5, metalness: 0.4 });

  constructor(private readonly scene: THREE.Scene, private readonly arena: Arena) {}

  spawn(id: number, o: [number, number, number], v: [number, number, number]): void {
    const mesh = new THREE.Mesh(this.geo, this.mat);
    mesh.castShadow = true;
    mesh.position.set(...o);
    this.scene.add(mesh);
    this.live.set(id, { mesh, g: { x: o[0], y: o[1], z: o[2], vx: v[0], vy: v[1], vz: v[2] } });
  }

  remove(id: number): void {
    const l = this.live.get(id);
    if (!l) return;
    this.scene.remove(l.mesh);
    this.live.delete(id);
  }

  update(dt: number): void {
    for (const l of this.live.values()) {
      let rest = Math.min(dt, 0.1);
      while (rest > 0) { const h = Math.min(rest, 1 / 60); stepGrenade(l.g, h, this.arena.map); rest -= h; }
      l.mesh.position.set(l.g.x, l.g.y, l.g.z);
      l.mesh.rotation.x += dt * 8;
    }
  }

  clear(): void { for (const id of [...this.live.keys()]) this.remove(id); }
}
