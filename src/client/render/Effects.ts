import * as THREE from 'three';
import type { MapDef } from '@shared/maps';
import { castMapHit } from '@shared/sim';

interface Tracer { mesh: THREE.Mesh; from: THREE.Vector3; dir: THREE.Vector3; len: number; t: number }
interface Marker { mesh: THREE.Mesh; life: number; age: number }
interface Spark { mesh: THREE.Mesh; v: THREE.Vector3; life: number; age: number }
interface Casing { mesh: THREE.Mesh; v: THREE.Vector3; spin: THREE.Vector3; age: number; rest: boolean; floor: number }
interface Puff { sprite: THREE.Sprite; v: THREE.Vector3; age: number; life: number; size: number; alpha: number }

/** How much detail the effects use (set by the graphics preset). */
export interface EffectsQuality { decals: number; casings: number; smoke: boolean; sparks: number }
export const EFFECTS_QUALITY: Record<'low' | 'medium' | 'high' | 'ultra', EffectsQuality> = {
  low: { decals: 24, casings: 0, smoke: false, sparks: 0.5 },
  medium: { decals: 60, casings: 16, smoke: true, sparks: 0.8 },
  high: { decals: 120, casings: 40, smoke: true, sparks: 1 },
  ultra: { decals: 220, casings: 80, smoke: true, sparks: 1 },
};

function radialTexture(stops: [number, string][], size = 64): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) grad.addColorStop(o, col);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A bullet hole: dark burnt centre, cracked lighter rim. */
function holeTexture(): THREE.CanvasTexture {
  const s = 64, c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grad.addColorStop(0, 'rgba(10,8,6,1)'); grad.addColorStop(0.22, 'rgba(20,16,12,.95)');
  grad.addColorStop(0.4, 'rgba(60,50,40,.55)'); grad.addColorStop(1, 'rgba(60,50,40,0)');
  g.fillStyle = grad; g.fillRect(0, 0, s, s);
  g.strokeStyle = 'rgba(25,20,15,.6)'; g.lineWidth = 1.2;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.random() * 0.6;
    g.beginPath(); g.moveTo(s / 2 + Math.cos(a) * 6, s / 2 + Math.sin(a) * 6);
    g.lineTo(s / 2 + Math.cos(a) * (14 + Math.random() * 12), s / 2 + Math.sin(a) * (14 + Math.random() * 12)); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Short-lived visual effects. Shared geometry/materials and one persistent light => no shader recompiles while shooting. */
export class Effects {
  private readonly group = new THREE.Group();
  private tracers: Tracer[] = [];
  private sparks: Spark[] = [];
  private markers: Marker[] = [];
  private casings: Casing[] = [];
  private puffs: Puff[] = [];
  private decals: THREE.Mesh[] = [];
  private readonly ringGeo = new THREE.RingGeometry(1.6, 2.0, 40).rotateX(-Math.PI / 2);
  private readonly beamGeo = new THREE.CylinderGeometry(0.12, 0.12, 60, 8, 1, true);
  private readonly tracerGeo = new THREE.BoxGeometry(0.02, 0.02, 1);
  private readonly sparkGeo = new THREE.BoxGeometry(0.05, 0.05, 0.05);
  private readonly casingGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.045, 6).rotateZ(Math.PI / 2);
  private readonly decalGeo = new THREE.PlaneGeometry(0.13, 0.13);
  private readonly mats = new Map<number, THREE.MeshBasicMaterial>();
  private readonly tracerMat = new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  private readonly casingMat = new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 0.9, roughness: 0.3 });
  private readonly decalMat = new THREE.MeshBasicMaterial({ map: holeTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
  private readonly smokeTex = radialTexture([[0, 'rgba(255,255,255,.55)'], [0.5, 'rgba(230,230,230,.22)'], [1, 'rgba(220,220,220,0)']]);
  private readonly light = new THREE.PointLight(0xffc060, 0, 12);
  private lightLife = 0;
  q: EffectsQuality = EFFECTS_QUALITY.high;

  constructor(scene: THREE.Scene) {
    this.group.add(this.light);
    scene.add(this.group);
  }

  private mat(color: number): THREE.MeshBasicMaterial {
    let m = this.mats.get(color);
    if (!m) { m = new THREE.MeshBasicMaterial({ color, fog: false }); this.mats.set(color, m); }
    return m;
  }

  tracer(from: THREE.Vector3, to: THREE.Vector3): void {
    const mesh = new THREE.Mesh(this.tracerGeo, this.tracerMat);
    this.group.add(mesh);
    const dir = new THREE.Vector3().subVectors(to, from);
    const len = dir.length();
    dir.normalize();
    this.tracers.push({ mesh, from: from.clone(), dir, len, t: 0 });
  }

  burst(pos: THREE.Vector3, color = 0xffd070, n = 8, speed = 3): void {
    n = Math.round(n * this.q.sparks);
    for (let i = 0; i < n; i++) {
      const mesh = new THREE.Mesh(this.sparkGeo, this.mat(color));
      mesh.position.copy(pos);
      this.group.add(mesh);
      this.sparks.push({
        mesh, life: 0.35 + Math.random() * 0.25, age: 0,
        v: new THREE.Vector3((Math.random() - 0.5) * speed, Math.random() * speed, (Math.random() - 0.5) * speed),
      });
    }
  }

  flash(pos: THREE.Vector3, color = 0xffc060, intensity = 6, life = 0.05): void {
    this.light.position.copy(pos);
    this.light.color.setHex(color);
    this.light.intensity = intensity;
    this.lightLife = life;
  }

  /** Soft smoke puffs drifting from a muzzle (or an explosion when `big`). */
  smoke(pos: THREE.Vector3, dir: THREE.Vector3 | null, big = false): void {
    if (!this.q.smoke) return;
    const n = big ? 10 : 2;
    for (let i = 0; i < n; i++) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smokeTex, transparent: true, depthWrite: false, opacity: 0, color: big ? 0x777777 : 0xdddddd }));
      sprite.position.copy(pos);
      const size = big ? 1.5 + Math.random() * 1.5 : 0.18 + Math.random() * 0.1;
      sprite.scale.setScalar(size);
      this.group.add(sprite);
      const v = dir ? dir.clone().multiplyScalar(0.6 + Math.random() * 0.6) : new THREE.Vector3();
      v.x += (Math.random() - 0.5) * (big ? 3 : 0.3); v.z += (Math.random() - 0.5) * (big ? 3 : 0.3); v.y += big ? 1 + Math.random() * 2 : 0.35;
      this.puffs.push({ sprite, v, age: 0, life: big ? 2.6 + Math.random() : 0.9 + Math.random() * 0.4, size, alpha: big ? 0.8 : 0.5 });
    }
    while (this.puffs.length > 120) this.removePuff(0);
  }

  private removePuff(i: number): void {
    const p = this.puffs[i] as Puff;
    this.group.remove(p.sprite);
    p.sprite.material.dispose();
    this.puffs.splice(i, 1);
  }

  /** Brass ejected to the right of the gun; it bounces once on the floor and lies there for a bit. */
  casing(pos: THREE.Vector3, right: THREE.Vector3, floor = 0): void {
    if (this.q.casings <= 0) return;
    const mesh = new THREE.Mesh(this.casingGeo, this.casingMat);
    mesh.position.copy(pos);
    mesh.castShadow = false;
    this.group.add(mesh);
    const v = right.clone().multiplyScalar(1.6 + Math.random() * 0.8);
    v.y += 1.6 + Math.random() * 0.8;
    this.casings.push({ mesh, v, spin: new THREE.Vector3(Math.random() * 20, Math.random() * 20, Math.random() * 20), age: 0, rest: false, floor });
    while (this.casings.length > this.q.casings) { const c = this.casings.shift() as Casing; this.group.remove(c.mesh); }
  }

  /** A bullet hole on a surface (point + outward normal). */
  decal(pos: THREE.Vector3, normal: THREE.Vector3): void {
    if (this.q.decals <= 0) return;
    const m = new THREE.Mesh(this.decalGeo, this.decalMat);
    m.position.copy(pos).addScaledVector(normal, 0.012);
    m.lookAt(m.position.x + normal.x, m.position.y + normal.y, m.position.z + normal.z);
    m.rotateZ(Math.random() * Math.PI * 2);
    m.scale.setScalar(0.7 + Math.random() * 0.6);
    this.group.add(m);
    this.decals.push(m);
    while (this.decals.length > this.q.decals) this.group.remove(this.decals.shift() as THREE.Mesh);
  }

  /**
   * Visuals of a bullet: tracer from the muzzle, then holes, dust and sparks where it hits the map.
   * `surfaces`: from traceShot (entry and exit holes when it went through thin cover).
   */
  impact(map: MapDef, from: THREE.Vector3, end: THREE.Vector3, eye: THREE.Vector3, surfaces?: { t: number; n: [number, number, number] }[], hitPlayer = false): void {
    this.tracer(from, end);
    const dir = new THREE.Vector3().subVectors(end, eye);
    const dist = dir.length();
    if (dist < 0.01) return;
    dir.divideScalar(dist);
    const list = surfaces ?? (() => {
      const h = castMapHit(map, eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, dist + 0.05);
      return h.t <= dist + 0.04 && !hitPlayer ? [{ t: h.t, n: h.n }] : [];
    })();
    for (const s of list) {
      const p = eye.clone().addScaledVector(dir, s.t);
      const n = new THREE.Vector3(...s.n);
      this.decal(p, n);
      this.burst(p.clone().addScaledVector(n, 0.03), 0xcfc6b4, 3, 2.2);
    }
    if (hitPlayer) this.burst(end, 0xaa1a1a, 5, 2.2);
  }

  /** Pulsing ring + light beam on the ground, e.g. airstrike target. */
  marker(x: number, z: number, seconds: number, color = 0xff3a2a): void {
    const mesh = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, fog: false, depthWrite: false }));
    mesh.position.set(x, 0.08, z);
    const beam = new THREE.Mesh(this.beamGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, fog: false, depthWrite: false, side: THREE.DoubleSide }));
    beam.position.set(0, 30, 0);
    mesh.add(beam);
    this.group.add(mesh);
    this.markers.push({ mesh, life: seconds, age: 0 });
  }

  explosion(pos: THREE.Vector3): void {
    this.burst(pos, 0xff9a30, 40, 9);
    this.burst(pos, 0x555555, 16, 5);
    this.flash(pos, 0xffa040, 40, 0.18);
    this.smoke(pos, null, true);
  }

  /** Remove the persistent effects (bullet holes, casings) when the map changes. */
  clearWorld(): void {
    for (const d of this.decals) this.group.remove(d);
    for (const c of this.casings) this.group.remove(c.mesh);
    this.decals = []; this.casings = [];
  }

  update(dt: number): void {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i] as Tracer;
      t.t += dt;
      const travelled = t.t * 320;
      const head = Math.min(t.len, travelled);
      const tail = Math.min(t.len, Math.max(0, travelled - 7));
      const seg = head - tail;
      if (travelled - 7 >= t.len || seg <= 0) { this.group.remove(t.mesh); this.tracers.splice(i, 1); continue; }
      t.mesh.scale.z = seg;
      t.mesh.position.copy(t.from).addScaledVector(t.dir, tail + seg / 2);
      t.mesh.lookAt(t.mesh.position.x + t.dir.x, t.mesh.position.y + t.dir.y, t.mesh.position.z + t.dir.z);
    }
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i] as Spark;
      s.age += dt;
      if (s.age >= s.life) { this.group.remove(s.mesh); this.sparks.splice(i, 1); continue; }
      s.v.y -= 12 * dt;
      s.mesh.position.addScaledVector(s.v, dt);
      s.mesh.scale.setScalar(1 - s.age / s.life);
    }
    for (const c of this.casings) {
      c.age += dt;
      if (c.rest) continue;
      c.v.y -= 14 * dt;
      c.mesh.position.addScaledVector(c.v, dt);
      c.mesh.rotation.x += c.spin.x * dt; c.mesh.rotation.y += c.spin.y * dt; c.mesh.rotation.z += c.spin.z * dt;
      if (c.mesh.position.y <= c.floor + 0.012) {
        c.mesh.position.y = c.floor + 0.012;
        if (c.v.y < -1.2) { c.v.y *= -0.3; c.v.x *= 0.5; c.v.z *= 0.5; c.spin.multiplyScalar(0.5); } else { c.rest = true; c.mesh.rotation.set(0, Math.random() * 6, Math.PI / 2); }
      }
    }
    for (let i = this.casings.length - 1; i >= 0; i--) if ((this.casings[i] as Casing).age > 8) { this.group.remove((this.casings[i] as Casing).mesh); this.casings.splice(i, 1); }
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i] as Puff;
      p.age += dt;
      if (p.age >= p.life) { this.removePuff(i); continue; }
      const k = p.age / p.life;
      p.v.multiplyScalar(Math.exp(-dt * 1.5));
      p.sprite.position.addScaledVector(p.v, dt);
      p.sprite.scale.setScalar(p.size * (1 + k * 2.2));
      p.sprite.material.opacity = p.alpha * Math.min(1, p.age * 12) * (1 - k);
    }
    for (let i = this.markers.length - 1; i >= 0; i--) {
      const m = this.markers[i] as Marker;
      m.age += dt;
      if (m.age >= m.life) {
        this.group.remove(m.mesh);
        m.mesh.traverse((o) => { if (o instanceof THREE.Mesh) (o.material as THREE.Material).dispose(); });
        this.markers.splice(i, 1);
        continue;
      }
      const k = m.age / m.life;
      m.mesh.scale.setScalar(1 + Math.sin(m.age * 14) * 0.12 + (1 - k) * 0.8);
      (m.mesh.material as THREE.MeshBasicMaterial).opacity = 0.5 + 0.5 * Math.abs(Math.sin(m.age * 10));
    }
    if (this.lightLife > 0) { this.lightLife -= dt; if (this.lightLife <= 0) this.light.intensity = 0; }
  }
}
