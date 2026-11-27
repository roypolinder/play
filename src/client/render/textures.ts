import * as THREE from 'three';

type Draw = (g: CanvasRenderingContext2D, size: number) => void;

function canvasTex(size: number, draw: Draw): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d') as CanvasRenderingContext2D, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function noise(g: CanvasRenderingContext2D, s: number, n: number, amt: number): void {
  for (let i = 0; i < n; i++) {
    g.fillStyle = `rgba(${Math.random() > 0.5 ? '255,255,255' : '0,0,0'},${Math.random() * amt})`;
    g.fillRect(Math.random() * s, Math.random() * s, 1 + Math.random() * 3, 1 + Math.random() * 3);
  }
}

/** All world textures are generated procedurally: no image assets to download. */
export function makeTextures() {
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
    g.fillStyle = '#c9ccd0';
    for (const [x, y] of [[14, 14], [s - 14, 14], [14, s - 14], [s - 14, s - 14]] as const) { g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); }
  });
  const wall = canvasTex(256, (g, s) => {
    g.fillStyle = '#5f6b78'; g.fillRect(0, 0, s, s);
    noise(g, s, 2500, 0.12);
    g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 3; g.strokeRect(2, 2, s - 4, s - 4);
    g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = 2; g.strokeRect(6, 6, s - 12, s - 12);
    g.fillStyle = 'rgba(0,0,0,0.4)';
    for (const [x, y] of [[14, 14], [s - 14, 14], [14, s - 14], [s - 14, s - 14], [s / 2, 14], [s / 2, s - 14]] as const) { g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill(); }
    g.fillStyle = '#e7b416';
    for (let x = -s; x < s * 2; x += 32) { g.beginPath(); g.moveTo(x, s); g.lineTo(x + 16, s); g.lineTo(x + 36, s - 20); g.lineTo(x + 20, s - 20); g.fill(); }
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
