import * as THREE from 'three';
import type { MapDef, Material } from '@shared/maps';
import { floorTexture, surfaceMaterial } from './textures';
import type { Theme } from './themes';

/** BoxGeometry whose UVs are scaled so textures keep a constant world size (`tile` metres per repeat). */
function boxGeo(w: number, h: number, d: number, tile: number): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const dims: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    const [a, b] = dims[f] as [number, number];
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, (uv.getX(i) * a) / tile, (uv.getY(i) * b) / tile);
    }
  }
  return g;
}

const SKY_VERT = 'varying vec3 vP; void main(){ vP=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }';
const SKY_FRAG = `uniform vec3 top,bottom,sun; uniform float stars; varying vec3 vP;
float hash(vec3 p){ p=fract(p*0.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
void main(){ float h=clamp(vP.y,0.,1.); vec3 c=mix(bottom,top,pow(h,0.55));
  float s=max(dot(normalize(vP),sun),0.); c+=vec3(1.,.92,.75)*(pow(s,900.)*4.+pow(s,10.)*.18)*(1.-stars*0.7);
  if(stars>0.5){ vec3 q=floor(normalize(vP)*180.); float r=hash(q); if(r>0.9965) c+=vec3(1.)*smoothstep(0.0,0.4,vP.y)*(0.5+0.5*hash(q+3.)); }
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
}`;

/** The 3D arena. `load()` can be called repeatedly: it swaps geometry and theme (used for map rotation and the menu preview). */
export class World {
  readonly scene = new THREE.Scene();
  readonly sky: THREE.Mesh;
  private readonly sun = new THREE.DirectionalLight(0xffffff, 1);
  private readonly hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
  private readonly skyMat: THREE.ShaderMaterial;
  private arena: THREE.Group | null = null;
  private shadows: boolean;

  constructor(shadows: boolean) {
    this.shadows = shadows;
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
      uniforms: { top: { value: new THREE.Color() }, bottom: { value: new THREE.Color() }, sun: { value: new THREE.Vector3(0, 1, 0) }, stars: { value: 0 } },
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(300, 24, 16), this.skyMat);
    this.sky.renderOrder = -1;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.05;
    this.scene.add(this.sky, this.hemi, this.sun);
  }

  setShadows(on: boolean): void { this.shadows = on; this.sun.castShadow = on; }

  load(map: MapDef, theme: Theme): void {
    this.disposeArena();
    const arena = new THREE.Group();
    this.arena = arena;
    this.scene.add(arena);

    // atmosphere
    const u = this.skyMat.uniforms as { top: { value: THREE.Color }; bottom: { value: THREE.Color }; sun: { value: THREE.Vector3 }; stars: { value: number } };
    u.top.value.setHex(theme.sky.top); u.bottom.value.setHex(theme.sky.bottom);
    u.sun.value.set(...theme.sky.sunDir).normalize();
    u.stars.value = theme.sky.stars ? 1 : 0;
    this.scene.fog = new THREE.Fog(theme.fog.color, theme.fog.near, theme.fog.far);
    this.hemi.color.setHex(theme.hemi.sky); this.hemi.groundColor.setHex(theme.hemi.ground); this.hemi.intensity = theme.hemi.intensity;
    this.sun.color.setHex(theme.sun.color); this.sun.intensity = theme.sun.intensity; this.sun.position.set(...theme.sun.pos);
    this.sun.castShadow = this.shadows;
    const ext = map.half + 12, c = this.sun.shadow.camera;
    c.left = -ext; c.right = ext; c.top = ext; c.bottom = -ext; c.near = 1; c.far = 170;
    c.updateProjectionMatrix();

    // materials per role
    const mats = {} as Record<Material, THREE.MeshStandardMaterial>;
    for (const role of Object.keys(theme.surfaces) as Material[]) mats[role] = surfaceMaterial(theme.surfaces[role]);

    // floor
    const size = map.half * 2 + 2;
    const ft = floorTexture(theme.floor.style, theme.floor.base, theme.floor.accent);
    ft.repeat.set(size / 4, size / 4);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshStandardMaterial({ map: ft, roughness: 1 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    arena.add(floor);

    // geometry
    for (const b of map.boxes) {
      const m = new THREE.Mesh(boxGeo(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0, theme.surfaces[b.mat].tile), mats[b.mat]);
      m.position.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
      m.castShadow = true;
      m.receiveShadow = true;
      arena.add(m);
    }

    if (theme.strips) {
      const o = map.half - 0.05, len = map.half * 2;
      const strip = (x: number, z: number, w: number, d: number, color: number) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.25, d), new THREE.MeshBasicMaterial({ color }));
        m.position.set(x, 6.5, z);
        arena.add(m);
      };
      strip(0, -o, len, 0.1, theme.strips[0]); strip(0, o, len, 0.1, theme.strips[1]);
      strip(-o, 0, 0.1, len, theme.strips[2]); strip(o, 0, 0.1, len, theme.strips[3]);
    }
  }

  private disposeArena(): void {
    if (!this.arena) return;
    this.scene.remove(this.arena);
    const seen = new Set<{ dispose(): void }>();
    this.arena.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      seen.add(o.geometry as THREE.BufferGeometry);
      for (const mat of Array.isArray(o.material) ? o.material : [o.material]) {
        const m = mat as THREE.MeshStandardMaterial;
        if (m.map) seen.add(m.map);
        seen.add(m);
      }
    });
    for (const d of seen) d.dispose();
    this.arena = null;
  }
}
