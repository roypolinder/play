import * as THREE from 'three';
import { boxes, HALF, type Material } from '@shared/map';
import { makeTextures } from './textures';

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

const TILE: Record<Material, number> = { concrete: 3, crate: 2, wall: 4, metal: 3 };

const SKY_VERT = 'varying vec3 vP; void main(){ vP=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }';
const SKY_FRAG = `uniform vec3 top,bottom,sun; varying vec3 vP;
void main(){ float h=clamp(vP.y,0.,1.); vec3 c=mix(bottom,top,pow(h,0.55));
  float s=max(dot(normalize(vP),sun),0.); c+=vec3(1.,.92,.75)*(pow(s,900.)*4.+pow(s,10.)*.18);
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
}`;

/** The static arena: lights, sky, floor, map geometry. */
export class World {
  readonly scene = new THREE.Scene();
  readonly sky: THREE.Mesh;
  private readonly sun: THREE.DirectionalLight;

  constructor(shadows: boolean) {
    const horizon = new THREE.Color(0xb7c4d2);
    this.scene.fog = new THREE.Fog(horizon, 45, 170);

    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(300, 24, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
        uniforms: { top: { value: new THREE.Color(0x2f6fc0) }, bottom: { value: horizon }, sun: { value: new THREE.Vector3(0.45, 0.65, 0.35).normalize() } },
      }),
    );
    this.sky.renderOrder = -1;
    this.scene.add(this.sky);

    this.scene.add(new THREE.HemisphereLight(0xd6e6ff, 0x6a6458, 1.1));
    this.sun = new THREE.DirectionalLight(0xfff0d6, 2.6);
    this.sun.position.set(30, 55, 22);
    this.sun.castShadow = shadows;
    this.sun.shadow.mapSize.set(1024, 1024);
    const c = this.sun.shadow.camera;
    c.left = -50; c.right = 50; c.top = 50; c.bottom = -50; c.near = 1; c.far = 160;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.05;
    this.scene.add(this.sun);

    const tex = makeTextures();
    const mats: Record<Material, THREE.MeshStandardMaterial> = {
      concrete: new THREE.MeshStandardMaterial({ map: tex.concrete, roughness: 0.95 }),
      crate: new THREE.MeshStandardMaterial({ map: tex.crate, roughness: 0.85 }),
      wall: new THREE.MeshStandardMaterial({ map: tex.wall, roughness: 0.7, metalness: 0.15 }),
      metal: new THREE.MeshStandardMaterial({ map: tex.metal, roughness: 0.45, metalness: 0.5 }),
    };

    tex.floor.repeat.set((HALF * 2 + 2) / 4, (HALF * 2 + 2) / 4);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2 + 2, HALF * 2 + 2), new THREE.MeshStandardMaterial({ map: tex.floor, roughness: 1 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    for (const b of boxes) {
      const m = new THREE.Mesh(boxGeo(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0, TILE[b.mat]), mats[b.mat]);
      m.position.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
      m.castShadow = true;
      m.receiveShadow = true;
      this.scene.add(m);
    }

    const neon = (x: number, z: number, w: number, d: number, color: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.25, d), new THREE.MeshBasicMaterial({ color }));
      m.position.set(x, 6.5, z);
      this.scene.add(m);
    };
    const o = HALF - 0.05;
    neon(0, -o, HALF * 2, 0.1, 0x20e0ff);
    neon(0, o, HALF * 2, 0.1, 0xff3fa4);
    neon(-o, 0, 0.1, HALF * 2, 0xffb020);
    neon(o, 0, 0.1, HALF * 2, 0x60ff70);
  }

  setShadows(on: boolean): void { this.sun.castShadow = on; }
}
