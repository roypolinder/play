import type { CamoId } from '@shared/weaponxp';
import * as THREE from 'three';
import type { AttachmentId } from '@shared/attachments';
import type { WeaponId } from '@shared/weapons';
import { buildGun } from './models/guns';

/**
 * Renders the in-game weapon models to PNG data URLs (for the class editor). One small WebGL renderer is shared and
 * created lazily; results are cached per weapon + attachments + size, so each picture is drawn once.
 */
let renderer: THREE.WebGLRenderer | null = null;
let failed = false;
const scene = new THREE.Scene();
const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 20);
const cache = new Map<string, string>();

function setup(): THREE.WebGLRenderer | null {
  if (renderer || failed) return renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setClearColor(0x000000, 0);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x6a5a4a, 3.2));
    const key = new THREE.DirectionalLight(0xffffff, 3.6); key.position.set(3, 4, 2); scene.add(key);
    const rim = new THREE.DirectionalLight(0xffb070, 2.4); rim.position.set(-3, 1, -3); scene.add(rim);
  } catch { failed = true; renderer = null; }
  return renderer;
}

/** Side view of a weapon, `w`x`h` px, or '' when WebGL is unavailable. */
export function gunPicture(id: WeaponId, att: readonly AttachmentId[] = [], w = 320, h = 140, camo: CamoId = 'none'): string {
  const key = `${id}|${[...att].sort().join(',')}|${w}x${h}|${camo}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const r = setup();
  if (!r) return '';
  const gun = buildGun(id, att, camo);
  const g = gun.group;
  g.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = false; });
  scene.add(g);
  const box = new THREE.Box3().setFromObject(g);
  const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  const aspect = w / h;
  const halfH = Math.max(size.z * 0.5 / aspect, size.y * 0.5) * 1.04;
  cam.left = -halfH * aspect; cam.right = halfH * aspect; cam.top = halfH; cam.bottom = -halfH;
  cam.position.set(c.x + 5, c.y + 0.35, c.z + 0.0001); cam.lookAt(c.x, c.y, c.z);
  cam.updateProjectionMatrix();
  r.setSize(w, h, false);
  r.render(scene, cam);
  const url = r.domElement.toDataURL('image/png');
  scene.remove(g);
  g.traverse((o) => { if (o instanceof THREE.Mesh && !o.userData.shared) o.geometry.dispose(); });
  cache.set(key, url);
  return url;
}
