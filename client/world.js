import * as THREE from 'three';
import { boxes, HALF } from '../shared/map.js';

function canvasTex(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function noise(g, s, n, amt, light = true) {
  for (let i = 0; i < n; i++) {
    const v = Math.random();
    g.fillStyle = `rgba(${light && v > 0.5 ? '255,255,255' : '0,0,0'},${Math.random() * amt})`;
    g.fillRect(Math.random() * s, Math.random() * s, 1 + Math.random() * 3, 1 + Math.random() * 3);
  }
}

function makeTextures() {
  const concrete = canvasTex(256, (g, s) => {
    g.fillStyle = '#8b8e92'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 30; i++) { g.fillStyle = `rgba(${Math.random() > 0.5 ? '255,255,255' : '0,0,0'},0.04)`; g.beginPath(); g.arc(Math.random() * s, Math.random() * s, 10 + Math.random() * 40, 0, 7); g.fill(); }
    noise(g, s, 4000, 0.18);
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 2; g.strokeRect(1, 1, s - 2, s - 2);
  });
  const crate = canvasTex(256, (g, s) => {
    g.fillStyle = '#a77b4b'; g.fillRect(0, 0, s, s);
    for (let x = 0; x < s; x += 32) { g.fillStyle = `rgba(0,0,0,${0.05 + Math.random() * 0.1})`; g.fillRect(x, 0, 2, s); }
    noise(g, s, 2500, 0.2);
    g.strokeStyle = '#5a3d20'; g.lineWidth = 14; g.strokeRect(7, 7, s - 14, s - 14);
    g.lineWidth = 10; g.beginPath(); g.moveTo(10, 10); g.lineTo(s - 10, s - 10); g.moveTo(s - 10, 10); g.lineTo(10, s - 10); g.stroke();
    g.fillStyle = '#c9ccd0'; for (const [x, y] of [[14, 14], [s - 14, 14], [14, s - 14], [s - 14, s - 14]]) { g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); }
  });
  const wall = canvasTex(256, (g, s) => {
    g.fillStyle = '#5f6b78'; g.fillRect(0, 0, s, s);
    noise(g, s, 2500, 0.12);
    g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 3; g.strokeRect(2, 2, s - 4, s - 4);
    g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = 2; g.strokeRect(6, 6, s - 12, s - 12);
    g.fillStyle = 'rgba(0,0,0,0.4)'; for (const [x, y] of [[14, 14], [s - 14, 14], [14, s - 14], [s - 14, s - 14], [s / 2, 14], [s / 2, s - 14]]) { g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill(); }
    g.fillStyle = '#e7b416'; for (let x = -s; x < s * 2; x += 32) { g.save(); g.beginPath(); g.moveTo(x, s); g.lineTo(x + 16, s); g.lineTo(x + 36, s - 20); g.lineTo(x + 20, s - 20); g.fill(); g.restore(); }
  });
  const metal = canvasTex(256, (g, s) => {
    g.fillStyle = '#48525c'; g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 16) { g.fillStyle = `rgba(255,255,255,${0.04 + (y % 32 ? 0.04 : 0)})`; g.fillRect(0, y, s, 2); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, y + 2, s, 2); }
    noise(g, s, 2000, 0.15);
    g.fillStyle = '#d9a517'; g.fillRect(0, 0, s, 18); g.fillStyle = '#16181b';
    for (let x = -20; x < s + 20; x += 36) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 18, 0); g.lineTo(x + 6, 18); g.lineTo(x - 12, 18); g.fill(); }
  });
  const floor = canvasTex(256, (g, s) => {
    g.fillStyle = '#6d7269'; g.fillRect(0, 0, s, s);
    noise(g, s, 7000, 0.15);
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 3; g.strokeRect(0, 0, s, s);
    g.strokeStyle = 'rgba(255,255,255,0.08)'; g.lineWidth = 1; g.strokeRect(4, 4, s - 8, s - 8);
  });
  return { concrete, crate, wall, metal, floor };
}

// Box geometry whose UVs are scaled so textures keep a constant world size (tile metres per repeat).
function boxGeo(w, h, d, tile) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile);
    }
  }
  return g;
}

export function createWorld(settings) {
  const scene = new THREE.Scene();
  const horizon = new THREE.Color(0xb7c4d2);
  scene.fog = new THREE.Fog(horizon, 45, 170);

  // Sky
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(300, 24, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(0x2f6fc0) }, bottom: { value: horizon }, sun: { value: new THREE.Vector3(0.45, 0.65, 0.35).normalize() } },
      vertexShader: 'varying vec3 vP; void main(){ vP=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `uniform vec3 top,bottom,sun; varying vec3 vP;
        void main(){ float h=clamp(vP.y,0.,1.); vec3 c=mix(bottom,top,pow(h,0.55));
          float s=max(dot(normalize(vP),sun),0.); c+=vec3(1.,.92,.75)*(pow(s,900.)*4.+pow(s,10.)*.18);
          gl_FragColor=vec4(c,1.);
          #include <colorspace_fragment>
        }`,
    }),
  );
  sky.renderOrder = -1;
  scene.add(sky);

  // Lights
  scene.add(new THREE.HemisphereLight(0xd6e6ff, 0x6a6458, 1.1));
  const sun = new THREE.DirectionalLight(0xfff0d6, 2.6);
  sun.position.set(30, 55, 22);
  sun.castShadow = settings.shadows;
  sun.shadow.mapSize.set(1024, 1024);
  const sc = sun.shadow.camera;
  sc.left = -50; sc.right = 50; sc.top = 50; sc.bottom = -50; sc.near = 1; sc.far = 160;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.05;
  scene.add(sun);

  const tex = makeTextures();
  const mats = {
    concrete: new THREE.MeshStandardMaterial({ map: tex.concrete, roughness: 0.95 }),
    crate: new THREE.MeshStandardMaterial({ map: tex.crate, roughness: 0.85 }),
    wall: new THREE.MeshStandardMaterial({ map: tex.wall, roughness: 0.7, metalness: 0.15 }),
    metal: new THREE.MeshStandardMaterial({ map: tex.metal, roughness: 0.45, metalness: 0.5 }),
  };
  const tiles = { concrete: 3, crate: 2, wall: 4, metal: 3 };

  // Floor
  tex.floor.repeat.set(HALF * 2 / 4, HALF * 2 / 4);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2 + 2, HALF * 2 + 2), new THREE.MeshStandardMaterial({ map: tex.floor, roughness: 1 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  tex.floor.repeat.set((HALF * 2 + 2) / 4, (HALF * 2 + 2) / 4);

  // Map boxes
  for (const b of boxes) {
    const w = b.x1 - b.x0, h = b.y1 - b.y0, d = b.z1 - b.z0;
    const m = new THREE.Mesh(boxGeo(w, h, d, tiles[b.mat]), mats[b.mat]);
    m.position.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
    m.castShadow = true;
    m.receiveShadow = true;
    scene.add(m);
  }

  // Neon strips on the inside of the outer walls
  const neon = (x, y, z, w, h, d, color) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color }));
    m.position.set(x, y, z);
    scene.add(m);
  };
  const o = HALF - 0.05;
  neon(0, 6.5, -o, HALF * 2, 0.25, 0.1, 0x20e0ff);
  neon(0, 6.5, o, HALF * 2, 0.25, 0.1, 0xff3fa4);
  neon(-o, 6.5, 0, 0.1, 0.25, HALF * 2, 0xffb020);
  neon(o, 6.5, 0, 0.1, 0.25, HALF * 2, 0x60ff70);

  // ---- effects (shared materials, one persistent light: no shader recompiles while shooting)
  const fxGroup = new THREE.Group();
  scene.add(fxGroup);
  const tracers = [];
  const tracerGeo = new THREE.BoxGeometry(0.025, 0.025, 1);
  const sparks = [];
  const sparkGeo = new THREE.BoxGeometry(0.06, 0.06, 0.06);
  const matCache = new Map();
  const basic = (color) => {
    let m = matCache.get(color);
    if (!m) { m = new THREE.MeshBasicMaterial({ color, fog: false }); matCache.set(color, m); }
    return m;
  };
  const flashLight = new THREE.PointLight(0xffc060, 0, 12);
  fxGroup.add(flashLight);
  let flashLife = 0;

  const fx = {
    tracer(from, to, color = 0xffe9a0) {
      const mesh = new THREE.Mesh(tracerGeo, basic(color));
      fxGroup.add(mesh);
      const dir = new THREE.Vector3().subVectors(to, from);
      const len = dir.length();
      dir.normalize();
      tracers.push({ mesh, from: from.clone(), dir, len, t: 0 });
    },
    burst(pos, color = 0xffd070, n = 8, speed = 3) {
      for (let i = 0; i < n; i++) {
        const mesh = new THREE.Mesh(sparkGeo, basic(color));
        mesh.position.copy(pos);
        fxGroup.add(mesh);
        sparks.push({
          mesh, life: 0.35 + Math.random() * 0.25, age: 0,
          v: new THREE.Vector3((Math.random() - 0.5) * speed, Math.random() * speed, (Math.random() - 0.5) * speed),
        });
      }
    },
    flash(pos, color = 0xffc060, intensity = 6, life = 0.05) {
      flashLight.position.copy(pos);
      flashLight.color.setHex(color);
      flashLight.intensity = intensity;
      flashLife = life;
    },
    update(dt) {
      for (let i = tracers.length - 1; i >= 0; i--) {
        const t = tracers[i];
        t.t += dt;
        const travelled = t.t * 260;
        const head = Math.min(t.len, travelled);
        const tail = Math.min(t.len, Math.max(0, travelled - 6));
        const segLen = head - tail;
        if (travelled - 6 >= t.len || segLen <= 0) { fxGroup.remove(t.mesh); tracers.splice(i, 1); continue; }
        t.mesh.scale.z = segLen;
        t.mesh.position.copy(t.from).addScaledVector(t.dir, tail + segLen / 2);
        t.mesh.lookAt(t.mesh.position.x + t.dir.x, t.mesh.position.y + t.dir.y, t.mesh.position.z + t.dir.z);
      }
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.age += dt;
        if (s.age >= s.life) { fxGroup.remove(s.mesh); sparks.splice(i, 1); continue; }
        s.v.y -= 12 * dt;
        s.mesh.position.addScaledVector(s.v, dt);
        s.mesh.scale.setScalar(1 - s.age / s.life);
      }
      if (flashLife > 0) { flashLife -= dt; if (flashLife <= 0) flashLight.intensity = 0; }
    },
  };

  return {
    scene, sun, sky, fx,
    setShadows(on) { sun.castShadow = on; },
  };
}
