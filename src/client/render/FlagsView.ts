import * as THREE from 'three';
import { FLAG_NAMES, FLAG_RADIUS } from '@shared/flags';
import { TEAMS, type TeamId } from '@shared/teams';

const NEUTRAL = 0xb4bcc6;
const colorOf = (owner: number): number => (owner < 0 ? NEUTRAL : new THREE.Color(TEAMS[owner as TeamId].css).getHex());

interface View { root: THREE.Group; cloth: THREE.Mesh; ring: THREE.Mesh; beam: THREE.Mesh }

/** Domination capture points in the 3D world: ground ring, pole, banner and a light beam in the owner's colour. */
export class FlagsView {
  private views: View[] = [];
  private t = 0;
  state: { owner: number; cap: number; capTeam: number }[] = [];
  positions: { x: number; z: number }[] = [];

  constructor(private readonly scene: THREE.Scene) {}

  setup(points: { x: number; z: number }[]): void {
    this.clear();
    this.positions = points;
    this.state = points.map(() => ({ owner: -1, cap: 0, capTeam: -1 }));
    for (const p of points) {
      const root = new THREE.Group();
      root.position.set(p.x, 0, p.z);
      const ring = new THREE.Mesh(new THREE.RingGeometry(FLAG_RADIUS - 0.35, FLAG_RADIUS, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: NEUTRAL, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }));
      ring.position.y = 0.06;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 4.2, 8), new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.6, metalness: 0.5 }));
      pole.position.y = 2.1;
      const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.9), new THREE.MeshBasicMaterial({ color: NEUTRAL, side: THREE.DoubleSide }));
      cloth.position.set(0.8, 3.7, 0);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 40, 12, 1, true), new THREE.MeshBasicMaterial({ color: NEUTRAL, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, fog: false }));
      beam.position.y = 20;
      root.add(ring, pole, cloth, beam);
      this.scene.add(root);
      this.views.push({ root, cloth, ring, beam });
    }
  }

  apply(f: [number, number, number][]): void {
    f.forEach(([owner, cap, capTeam], i) => { if (this.state[i]) this.state[i] = { owner, cap, capTeam }; });
  }

  update(dt: number): void {
    this.t += dt;
    this.views.forEach((v, i) => {
      const s = this.state[i] ?? { owner: -1, cap: 0, capTeam: -1 };
      const c = colorOf(s.owner);
      (v.cloth.material as THREE.MeshBasicMaterial).color.setHex(c);
      (v.beam.material as THREE.MeshBasicMaterial).color.setHex(c);
      const ring = v.ring.material as THREE.MeshBasicMaterial;
      // while being captured the ring blends towards the capturing team's colour and pulses
      ring.color.setHex(c).lerp(new THREE.Color(colorOf(s.capTeam)), s.capTeam >= 0 ? s.cap / 100 : 0);
      ring.opacity = s.capTeam >= 0 ? 0.55 + 0.4 * Math.abs(Math.sin(this.t * 6)) : 0.8;
      v.cloth.rotation.y = Math.sin(this.t * 3 + i) * 0.25;
    });
  }

  clear(): void {
    for (const v of this.views) {
      this.scene.remove(v.root);
      v.root.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
    }
    this.views = []; this.state = []; this.positions = [];
  }

  get active(): boolean { return this.views.length > 0; }
  label(i: number): string { return FLAG_NAMES[i] ?? '?'; }
}
