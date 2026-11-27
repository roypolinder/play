import * as THREE from 'three';
import type { FloorStyle, SurfaceDef, SurfaceStyle } from './themes';

type Painter = (g: CanvasRenderingContext2D, s: number, base: string, accent: string) => void;

function noise(g: CanvasRenderingContext2D, s: number, n: number, amt: number): void {
  for (let i = 0; i < n; i++) {
    g.fillStyle = `rgba(${Math.random() > 0.5 ? '255,255,255' : '0,0,0'},${Math.random() * amt})`;
    g.fillRect(Math.random() * s, Math.random() * s, 1 + Math.random() * 3, 1 + Math.random() * 3);
  }
}
const fill = (g: CanvasRenderingContext2D, s: number, c: string) => { g.fillStyle = c; g.fillRect(0, 0, s, s); };

/** Procedural surface painters. All world textures are generated: no image assets to download. */
const PAINTERS: Record<SurfaceStyle | `floor-${FloorStyle}`, Painter> = {
  concrete: (g, s, base) => {
    fill(g, s, base);
    for (let i = 0; i < 30; i++) { g.fillStyle = `rgba(${Math.random() > 0.5 ? '255,255,255' : '0,0,0'},0.04)`; g.beginPath(); g.arc(Math.random() * s, Math.random() * s, 10 + Math.random() * 40, 0, 7); g.fill(); }
    noise(g, s, 4000, 0.18);
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 2; g.strokeRect(1, 1, s - 2, s - 2);
  },
  crate: (g, s, base, accent) => {
    fill(g, s, base);
    for (let x = 0; x < s; x += 32) { g.fillStyle = `rgba(0,0,0,${0.05 + Math.random() * 0.1})`; g.fillRect(x, 0, 2, s); }
    noise(g, s, 2500, 0.2);
    g.strokeStyle = accent; g.lineWidth = 14; g.strokeRect(7, 7, s - 14, s - 14);
    g.lineWidth = 10; g.beginPath(); g.moveTo(10, 10); g.lineTo(s - 10, s - 10); g.moveTo(s - 10, 10); g.lineTo(10, s - 10); g.stroke();
    g.fillStyle = '#c9ccd0';
    for (const [x, y] of [[14, 14], [s - 14, 14], [14, s - 14], [s - 14, s - 14]] as const) { g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); }
  },
  panel: (g, s, base, accent) => {
    fill(g, s, base);
    noise(g, s, 2500, 0.12);
    g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 3; g.strokeRect(2, 2, s - 4, s - 4);
    g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = 2; g.strokeRect(6, 6, s - 12, s - 12);
    g.fillStyle = 'rgba(0,0,0,0.4)';
    for (const [x, y] of [[14, 14], [s - 14, 14], [14, s - 14], [s - 14, s - 14], [s / 2, 14], [s / 2, s - 14]] as const) { g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill(); }
    g.fillStyle = accent;
    for (let x = -s; x < s * 2; x += 32) { g.beginPath(); g.moveTo(x, s); g.lineTo(x + 16, s); g.lineTo(x + 36, s - 20); g.lineTo(x + 20, s - 20); g.fill(); }
  },
  metal: (g, s, base, accent) => {
    fill(g, s, base);
    for (let y = 0; y < s; y += 16) { g.fillStyle = `rgba(255,255,255,${0.04 + (y % 32 ? 0.04 : 0)})`; g.fillRect(0, y, s, 2); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, y + 2, s, 2); }
    noise(g, s, 2000, 0.15);
    g.fillStyle = accent; g.fillRect(0, 0, s, 18); g.fillStyle = '#16181b';
    for (let x = -20; x < s + 20; x += 36) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 18, 0); g.lineTo(x + 6, 18); g.lineTo(x - 12, 18); g.fill(); }
  },
  adobe: (g, s, base, accent) => {
    fill(g, s, base);
    const bh = 32, bw = 64;
    for (let row = 0; row < s / bh; row++) {
      for (let x = -(row % 2) * (bw / 2); x < s; x += bw) {
        g.fillStyle = `rgba(${Math.random() > 0.5 ? '255,235,200' : '60,40,10'},${0.04 + Math.random() * 0.08})`;
        g.fillRect(x + 1, row * bh + 1, bw - 2, bh - 2);
      }
      g.fillStyle = accent; g.fillRect(0, row * bh, s, 2);
      for (let x = -(row % 2) * (bw / 2); x < s; x += bw) g.fillRect(x, row * bh, 2, bh);
    }
    noise(g, s, 3500, 0.16);
  },
  sandstone: (g, s, base, accent) => {
    fill(g, s, base);
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(${Math.random() > 0.5 ? '255,245,215' : '90,60,20'},0.05)`; g.beginPath(); g.arc(Math.random() * s, Math.random() * s, 8 + Math.random() * 36, 0, 7); g.fill(); }
    noise(g, s, 4500, 0.16);
    g.strokeStyle = accent; g.lineWidth = 3; g.strokeRect(1, 1, s - 2, s - 2);
  },
  ice: (g, s, base, accent) => {
    const grad = g.createLinearGradient(0, 0, s, s);
    grad.addColorStop(0, base); grad.addColorStop(1, accent);
    g.fillStyle = grad; g.fillRect(0, 0, s, s);
    g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 1.5;
    for (let i = 0; i < 14; i++) {
      g.beginPath(); let x = Math.random() * s, y = Math.random() * s; g.moveTo(x, y);
      for (let k = 0; k < 4; k++) { x += (Math.random() - 0.5) * 70; y += (Math.random() - 0.5) * 70; g.lineTo(x, y); }
      g.stroke();
    }
    noise(g, s, 1500, 0.1);
    g.strokeStyle = 'rgba(40,80,120,0.4)'; g.lineWidth = 3; g.strokeRect(1, 1, s - 2, s - 2);
  },
  snow: (g, s, base, accent) => {
    fill(g, s, base);
    for (let i = 0; i < 50; i++) { g.fillStyle = accent + '22'; g.beginPath(); g.arc(Math.random() * s, Math.random() * s, 6 + Math.random() * 30, 0, 7); g.fill(); }
    noise(g, s, 3000, 0.1);
    g.strokeStyle = 'rgba(120,150,180,0.35)'; g.lineWidth = 2; g.strokeRect(1, 1, s - 2, s - 2);
  },
  neon: (g, s, base, accent) => {
    fill(g, s, base);
    noise(g, s, 1200, 0.08);
    g.strokeStyle = accent; g.lineWidth = 4; g.strokeRect(6, 6, s - 12, s - 12);
    g.lineWidth = 2; g.globalAlpha = 0.7;
    g.beginPath(); g.moveTo(6, s / 2); g.lineTo(s - 6, s / 2); g.moveTo(s / 2, 6); g.lineTo(s / 2, s - 6); g.stroke();
    g.globalAlpha = 1; g.fillStyle = accent;
    for (const [x, y] of [[s / 2, s / 2], [30, 30], [s - 30, s - 30]] as const) { g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); }
  },
  'floor-asphalt': (g, s, base) => {
    fill(g, s, base);
    noise(g, s, 7000, 0.15);
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 3; g.strokeRect(0, 0, s, s);
    g.strokeStyle = 'rgba(255,255,255,0.08)'; g.lineWidth = 1; g.strokeRect(4, 4, s - 8, s - 8);
  },
  'floor-sand': (g, s, base, accent) => {
    fill(g, s, base);
    for (let y = 0; y < s; y += 10) { g.strokeStyle = accent + '55'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, y); for (let x = 0; x <= s; x += 16) g.lineTo(x, y + Math.sin((x + y) * 0.1) * 3); g.stroke(); }
    noise(g, s, 9000, 0.14);
  },
  'floor-snow': (g, s, base, accent) => {
    fill(g, s, base);
    for (let i = 0; i < 60; i++) { g.fillStyle = accent + '30'; g.beginPath(); g.arc(Math.random() * s, Math.random() * s, 8 + Math.random() * 34, 0, 7); g.fill(); }
    noise(g, s, 6000, 0.08);
  },
  'floor-grid': (g, s, base, accent) => {
    fill(g, s, base);
    g.strokeStyle = accent; g.lineWidth = 3; g.strokeRect(1, 1, s - 2, s - 2);
    g.globalAlpha = 0.35; g.lineWidth = 1; g.strokeRect(s / 2, s / 2, 0.1, 0.1);
    g.beginPath(); g.moveTo(s / 2, 0); g.lineTo(s / 2, s); g.moveTo(0, s / 2); g.lineTo(s, s / 2); g.stroke();
    g.globalAlpha = 1;
  },
};

function paint(key: keyof typeof PAINTERS, base: string, accent: string): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  PAINTERS[key](c.getContext('2d') as CanvasRenderingContext2D, size, base, accent);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function surfaceMaterial(def: SurfaceDef): THREE.MeshStandardMaterial {
  const map = paint(def.style, def.base, def.accent);
  const m = new THREE.MeshStandardMaterial({ map, roughness: def.roughness, metalness: def.metalness });
  if (def.glow) { m.emissiveMap = map; m.emissive = new THREE.Color(0xffffff); m.emissiveIntensity = 0.9; }
  return m;
}

export function floorTexture(style: FloorStyle, base: string, accent: string): THREE.CanvasTexture {
  return paint(`floor-${style}`, base, accent);
}
