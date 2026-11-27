import * as THREE from 'three';
import { PLAYER } from '@shared/constants';

/** The main camera: first-person, death cam, and the slow orbit used behind the menu. */
export class CameraRig {
  readonly camera = new THREE.PerspectiveCamera(90, 1, 0.05, 500);
  private orbit = 0;
  private shake = 0;

  constructor() { this.camera.rotation.order = 'YXZ'; }

  setAspect(a: number): void { this.camera.aspect = a; this.camera.updateProjectionMatrix(); }

  addShake(v: number): void { this.shake = Math.min(1, this.shake + v); }

  setFov(fov: number): void {
    if (Math.abs(this.camera.fov - fov) > 0.01) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
  }

  /** Slow cinematic orbit around the arena (main menu). */
  orbitMenu(dt: number, half: number): void {
    this.orbit += dt * 0.08;
    this.camera.position.set(Math.cos(this.orbit) * half * 0.75, half * 0.33, Math.sin(this.orbit) * half * 0.75);
    this.camera.lookAt(0, 2, 0);
    this.setFov(70);
  }

  firstPerson(x: number, y: number, z: number, yaw: number, pitch: number, roll: number, dt: number): void {
    this.camera.position.set(x, y + PLAYER.eye, z);
    let sx = 0, sy = 0;
    if (this.shake > 0.001) {
      sx = (Math.random() - 0.5) * this.shake * 0.05;
      sy = (Math.random() - 0.5) * this.shake * 0.05;
      this.shake *= Math.pow(0.02, dt);
    }
    this.camera.rotation.set(pitch + sy, yaw + sx, roll, 'YXZ');
  }
}
