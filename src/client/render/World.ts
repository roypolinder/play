import * as THREE from 'three';
import type { MapBox, MapDef, Material } from '@shared/maps';
import { floorTexture, surfaceMaterial } from './textures';
import type { Theme } from './themes';
import { placeModel, preloadModels } from './models/furniture';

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

/** Graphics settings the world cares about. */
export interface WorldQuality { shadows: boolean; shadowRes: number; lights: number }

const std = (color: number, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0.1, ...o });

/** Detailed models for prop boxes (their collision box stays the same). */
function buildProp(b: MapBox, theme: Theme, out: THREE.Group, mats: Map<string, THREE.Material>): void {
  const mat = (key: string, make: () => THREE.Material) => { let m = mats.get(key); if (!m) { m = make(); mats.set(key, m); } return m; };
  const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, w = b.x1 - b.x0, d = b.z1 - b.z0, h = b.y1 - b.y0;
  const g = new THREE.Group();
  g.position.set(cx, b.y0, cz);
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, ry = 0) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z); o.rotation.y = ry; o.castShadow = true; o.receiveShadow = true;
    g.add(o);
    return o;
  };
  const along = w >= d; // long side along x
  switch (b.prop) {
    case 'barrel': {
      const body = mat('barrel', () => std(theme.props.barrel, { metalness: 0.5, roughness: 0.45 }));
      const ring = mat('barrelRing', () => std(0x2a2a2a, { metalness: 0.7, roughness: 0.4 }));
      add(new THREE.CylinderGeometry(w / 2, w / 2, h, 18), body, 0, h / 2, 0);
      for (const y of [0.05, h * 0.36, h * 0.66, h - 0.05]) add(new THREE.CylinderGeometry(w / 2 + 0.012, w / 2 + 0.012, 0.04, 18), ring, 0, y, 0);
      add(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 8), ring, w * 0.22, h + 0.01, 0);
      break;
    }
    case 'sandbags': {
      const sand = mat('sand', () => std(theme.props.sand, { roughness: 1, metalness: 0 }));
      const len = along ? w : d, n = Math.max(2, Math.round(len / 0.62)), bag = new THREE.CapsuleGeometry(0.17, 0.32, 3, 8).rotateZ(Math.PI / 2).scale(1, 0.75, 1.25);
      for (let row = 0; row < 3; row++) for (let i = 0; i < n - (row % 2); i++) {
        const t = -len / 2 + (i + 0.5 + (row % 2) * 0.5) * (len / n);
        const o = add(bag, sand, along ? t : 0, 0.16 + row * 0.3, along ? 0 : t, along ? 0 : Math.PI / 2);
        o.rotation.z = (Math.random() - 0.5) * 0.12;
      }
      break;
    }
    case 'jersey': {
      const conc = mat('jersey', () => std(0xb0aca4, { roughness: 0.95, metalness: 0 }));
      const stripe = mat('stripe', () => std(theme.props.stripe, { roughness: 0.7 }));
      const len = along ? w : d, t = along ? d : w;
      const shape = new THREE.Shape();
      shape.moveTo(-t / 2, 0); shape.lineTo(t / 2, 0); shape.lineTo(t * 0.32, h * 0.25); shape.lineTo(t * 0.18, h); shape.lineTo(-t * 0.18, h); shape.lineTo(-t * 0.32, h * 0.25); shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: len, bevelEnabled: false }).translate(0, 0, -len / 2);
      add(geo, conc, 0, 0, 0, along ? Math.PI / 2 : 0);
      add(new THREE.BoxGeometry(along ? len * 0.98 : t * 0.4, 0.12, along ? t * 0.4 : len * 0.98), stripe, 0, h * 0.8, 0);
      break;
    }
    case 'lamp': {
      const pole = mat('pole', () => std(0x3a3d42, { metalness: 0.6, roughness: 0.4 }));
      const bulb = mat('bulb', () => new THREE.MeshBasicMaterial({ color: theme.lamp.color }));
      add(new THREE.CylinderGeometry(0.07, 0.11, h, 10), pole, 0, h / 2, 0);
      add(new THREE.BoxGeometry(0.9, 0.06, 0.08), pole, 0.4, h - 0.05, 0);
      add(new THREE.BoxGeometry(0.4, 0.1, 0.25), pole, 0.75, h - 0.1, 0);
      add(new THREE.BoxGeometry(0.34, 0.03, 0.2), bulb, 0.75, h - 0.165, 0).castShadow = false;
      break;
    }
    case 'tires': {
      const rubber = mat('rubber', () => std(0x1a1a1a, { roughness: 0.9, metalness: 0 }));
      const tor = new THREE.TorusGeometry(w * 0.34, w * 0.14, 8, 18).rotateX(Math.PI / 2);
      add(tor, rubber, 0, 0.17, 0); add(tor, rubber, 0.05, 0.5, -0.04);
      break;
    }
    case 'fence': {
      const wood = mat('wood', () => std(theme.props.wood, { roughness: 0.9, metalness: 0 }));
      const len = along ? w : d, n = Math.max(2, Math.round(len / 0.16));
      for (let i = 0; i < n; i++) {
        const t = -len / 2 + (i + 0.5) * (len / n);
        const o = add(new THREE.BoxGeometry(along ? len / n - 0.012 : 0.05, h - (i % 3) * 0.05, along ? 0.05 : len / n - 0.012), wood, along ? t : 0, (h - (i % 3) * 0.05) / 2, along ? 0 : t);
        o.material = mat(`wood${i % 3}`, () => std(new THREE.Color(theme.props.wood).multiplyScalar(0.85 + (i % 3) * 0.08).getHex(), { roughness: 0.9, metalness: 0 }));
      }
      for (const y of [0.35, h - 0.3]) add(new THREE.BoxGeometry(along ? len : 0.08, 0.1, along ? 0.08 : len), wood, 0, y, along ? 0.05 : 0).position[along ? 'z' : 'x'] = 0.06;
      break;
    }
    case 'pallets': {
      const wood = mat('pallet', () => std(theme.props.wood, { roughness: 0.9, metalness: 0 }));
      for (let i = 0; i < 6; i++) add(new THREE.BoxGeometry(w, 0.13, d), wood, 0, 0.07 + i * 0.15, 0).rotation.y = (Math.random() - 0.5) * 0.08;
      break;
    }
  }
  out.add(g);
}

/** A carpet/snow patch texture for the footstep-muffling zones. */
function softTexture(color: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  g.fillStyle = color; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(${Math.random() > 0.5 ? '255,255,255' : '0,0,0'},${Math.random() * 0.12})`; g.fillRect(Math.random() * 128, Math.random() * 128, 2, 2); }
  g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 4; g.strokeRect(2, 2, 124, 124);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** The 3D arena. `load()` can be called repeatedly: it swaps geometry and theme (used for map rotation and the menu preview). */
export class World {
  readonly scene = new THREE.Scene();
  readonly sky: THREE.Mesh;
  private readonly sun = new THREE.DirectionalLight(0xffffff, 1);
  private readonly hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
  private readonly skyMat: THREE.ShaderMaterial;
  private arena: THREE.Group | null = null;
  private q: WorldQuality;
  private last: { map: MapDef; theme: Theme } | null = null;

  constructor(q: WorldQuality) {
    this.q = q;
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
      uniforms: { top: { value: new THREE.Color() }, bottom: { value: new THREE.Color() }, sun: { value: new THREE.Vector3(0, 1, 0) }, stars: { value: 0 } },
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(300, 24, 16), this.skyMat);
    this.sky.renderOrder = -1;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.05;
    this.scene.add(this.sky, this.hemi, this.sun);
    this.applyShadowRes();
  }

  private applyShadowRes(): void {
    const r = this.q.shadowRes;
    if (this.sun.shadow.mapSize.x !== r) {
      this.sun.shadow.mapSize.set(r, r);
      this.sun.shadow.map?.dispose();
      (this.sun.shadow as { map: THREE.WebGLRenderTarget | null }).map = null;
    }
  }

  /** Change shadows / shadow resolution / number of real lamp lights. Rebuilds the arena if the light count changed. */
  setQuality(q: WorldQuality): void {
    const relight = q.lights !== this.q.lights;
    this.q = q;
    this.sun.castShadow = q.shadows;
    this.applyShadowRes();
    if (relight && this.last) this.load(this.last.map, this.last.theme);
  }

  load(map: MapDef, theme: Theme): void {
    this.disposeArena();
    this.last = { map, theme };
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
    this.sun.castShadow = this.q.shadows;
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

    // footstep-muffling patches
    if (map.zones.length) {
      const tex = softTexture(theme.soft);
      for (const z of map.zones) {
        const w = z.x1 - z.x0, d = z.z1 - z.z0;
        const t = tex.clone(); t.needsUpdate = true; t.repeat.set(w / 2, d / 2);
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ map: t, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1 }));
        m.rotation.x = -Math.PI / 2;
        m.position.set((z.x0 + z.x1) / 2, 0.012, (z.z0 + z.z1) / 2);
        m.receiveShadow = true;
        arena.add(m);
      }
    }

    // geometry (props get detailed models)
    const propMats = new Map<string, THREE.Material>();
    const alive = () => this.arena === arena;
    void preloadModels([...map.boxes.flatMap((b) => (b.model ? [b.model] : [])), ...map.decor.map((d) => d.model)]);
    for (const b of map.boxes) {
      if (b.prop === 'furniture' && b.model) {
        const at = { x: (b.x0 + b.x1) / 2, y: b.y0, z: (b.z0 + b.z1) / 2, w: b.x1 - b.x0, d: b.z1 - b.z0, h: b.y1 - b.y0, face: b.face ?? 0 };
        void placeModel(b.model, at, arena, alive).then((ok) => {
          if (ok || !alive()) return;
          // model unavailable: draw the collision box so nothing invisible blocks you
          const m = new THREE.Mesh(boxGeo(at.w, at.h, at.d, theme.surfaces[b.mat].tile), mats[b.mat]);
          m.position.set(at.x, at.y + at.h / 2, at.z);
          arena.add(m);
        });
        continue;
      }
      if (b.prop) { buildProp(b, theme, arena, propMats); continue; }
      const m = new THREE.Mesh(boxGeo(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0, theme.surfaces[b.mat].tile), mats[b.mat]);
      m.position.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
      m.castShadow = true;
      m.receiveShadow = true;
      arena.add(m);
    }

    for (const d of map.decor) void placeModel(d.model, d, arena, alive);

    // lamps: real lights for the closest-to-centre ones (as many as the preset allows), indoor fixtures always glow
    const fixture = new THREE.MeshBasicMaterial({ color: theme.lamp.indoor });
    const order = [...map.lights].sort((a, b) => Number(b.indoor) - Number(a.indoor) || Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
    order.forEach((l, i) => {
      if (l.indoor) {
        const f = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.06, 0.3), fixture);
        f.position.set(l.x, l.y + 0.2, l.z);
        arena.add(f);
      }
      if (i >= this.q.lights) return;
      const pl = new THREE.PointLight(l.indoor ? theme.lamp.indoor : theme.lamp.color, l.indoor ? theme.lamp.indoorIntensity : theme.lamp.intensity, l.indoor ? 11 : 16, 1.6);
      pl.position.set(l.indoor ? l.x : l.x + 0.75, l.y - (l.indoor ? 0.1 : 0.35), l.z);
      arena.add(pl);
    });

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
      if (o instanceof THREE.PointLight) { o.dispose(); return; }
      if (!(o instanceof THREE.Mesh) || o.userData.shared) return;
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
