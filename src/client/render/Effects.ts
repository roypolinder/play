import * as THREE from 'three';

interface Tracer { mesh: THREE.Mesh; from: THREE.Vector3; dir: THREE.Vector3; len: number; t: number }
interface Marker { mesh: THREE.Mesh; life: number; age: number }
interface Spark { mesh: THREE.Mesh; v: THREE.Vector3; life: number; age: number }

/** Short-lived visual effects. Shared geometry/materials and one persistent light => no shader recompiles while shooting. */
export class Effects {
  private readonly group = new THREE.Group();
  private tracers: Tracer[] = [];
  private sparks: Spark[] = [];
  private markers: Marker[] = [];
  private readonly ringGeo = new THREE.RingGeometry(1.6, 2.0, 40).rotateX(-Math.PI / 2);
  private readonly beamGeo = new THREE.CylinderGeometry(0.12, 0.12, 60, 8, 1, true);
  private readonly tracerGeo = new THREE.BoxGeometry(0.025, 0.025, 1);
  private readonly sparkGeo = new THREE.BoxGeometry(0.06, 0.06, 0.06);
  private readonly mats = new Map<number, THREE.MeshBasicMaterial>();
  private readonly light = new THREE.PointLight(0xffc060, 0, 12);
  private lightLife = 0;

  constructor(scene: THREE.Scene) {
    this.group.add(this.light);
    scene.add(this.group);
  }

  private mat(color: number): THREE.MeshBasicMaterial {
    let m = this.mats.get(color);
    if (!m) { m = new THREE.MeshBasicMaterial({ color, fog: false }); this.mats.set(color, m); }
    return m;
  }

  tracer(from: THREE.Vector3, to: THREE.Vector3, color = 0xffe9a0): void {
    const mesh = new THREE.Mesh(this.tracerGeo, this.mat(color));
    this.group.add(mesh);
    const dir = new THREE.Vector3().subVectors(to, from);
    const len = dir.length();
    dir.normalize();
    this.tracers.push({ mesh, from: from.clone(), dir, len, t: 0 });
  }

  burst(pos: THREE.Vector3, color = 0xffd070, n = 8, speed = 3): void {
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
  }

  update(dt: number): void {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i] as Tracer;
      t.t += dt;
      const travelled = t.t * 260;
      const head = Math.min(t.len, travelled);
      const tail = Math.min(t.len, Math.max(0, travelled - 6));
      const seg = head - tail;
      if (travelled - 6 >= t.len || seg <= 0) { this.group.remove(t.mesh); this.tracers.splice(i, 1); continue; }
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
