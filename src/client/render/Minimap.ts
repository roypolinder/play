import type { MapDef } from '@shared/maps';
import type { TeamId } from '@shared/teams';
import { TEAMS } from '@shared/teams';

export interface MinimapPlayer { x: number; z: number; yaw: number; team: TeamId; ghost: boolean; alive: boolean }
export interface MinimapView {
  /** Your team's UAV is up: every enemy is shown (arrows at the edge when out of range). */
  uav: boolean;
  /** An enemy Counter-UAV is jamming your radar. */
  jammed: boolean;
  /** Seconds, drives the sweep animation. */
  time: number;
  /** Domination capture points. */
  flags?: { x: number; z: number; owner: number }[];
  /** Team ping markers. */
  marks?: { x: number; z: number; enemy: boolean }[];
}

const S = 5; // pixels per metre
const SWEEP_SECONDS = 3.2;
const TAU = Math.PI * 2;

/**
 * Rotating radar (forward is up). Teammates show when in range. With a UAV, a radar sweep runs and every enemy is shown:
 * in range as a blip, out of range as an arrow on the map edge pointing towards them. Ghost-perk enemies stay hidden.
 */
export class Minimap {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly mapCanvas = document.createElement('canvas');
  private half = 40;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  }

  /** Pre-render the static layout of a map. */
  setMap(map: MapDef): void {
    this.half = map.half;
    this.mapCanvas.width = this.mapCanvas.height = map.half * 2 * S;
    const g = this.mapCanvas.getContext('2d') as CanvasRenderingContext2D;
    g.fillStyle = '#18202a'; g.fillRect(0, 0, this.mapCanvas.width, this.mapCanvas.height);
    for (const b of map.boxes) {
      g.fillStyle = b.y1 - b.y0 > 4 ? '#6b7a8c' : b.y1 > 2 ? '#47566a' : '#34414f';
      g.fillRect((b.x0 + map.half) * S, (b.z0 + map.half) * S, (b.x1 - b.x0) * S, (b.z1 - b.z0) * S);
    }
  }

  draw(me: { x: number; z: number; yaw: number }, myTeam: TeamId, players: Iterable<MinimapPlayer>, view: MinimapView): void {
    const c = this.ctx, w = this.canvas.width, h = this.canvas.height;
    c.clearRect(0, 0, w, h);
    if (view.jammed) { this.drawJammed(view.time); return; }
    const cx = w / 2, cy = h / 2;

    // terrain, rotated so forward is up
    c.save();
    c.translate(cx, cy);
    c.rotate(me.yaw);
    c.translate(-(me.x + this.half) * S, -(me.z + this.half) * S);
    c.drawImage(this.mapCanvas, 0, 0);
    c.restore();

    const sweep = ((view.time % SWEEP_SECONDS) / SWEEP_SECONDS) * TAU;
    if (view.uav) this.drawSweep(cx, cy, sweep);

    const cos = Math.cos(me.yaw), sin = Math.sin(me.yaw);
    const edge = cx - 12;
    for (const p of players) {
      if (!p.alive) continue;
      const friendly = p.team === myTeam;
      if (!friendly && (!view.uav || p.ghost)) continue;
      // position relative to me, rotated into radar space
      const rx = (p.x - me.x) * S, rz = (p.z - me.z) * S;
      const x = rx * cos - rz * sin, y = rx * sin + rz * cos;
      const inRange = Math.abs(x) < cx - 6 && Math.abs(y) < cy - 6;
      if (friendly) { if (inRange) this.dot(cx + x, cy + y, TEAMS[p.team].css, p.yaw, me.yaw, 1); continue; }

      // enemies: brighten when the sweep passes over them, then fade
      const a = Math.atan2(y, x);
      const since = (((sweep - a) % TAU) + TAU) % TAU;
      const pulse = 1 - since / TAU;
      if (inRange) {
        this.dot(cx + x, cy + y, TEAMS[p.team].css, p.yaw, me.yaw, 0.5 + 0.5 * pulse);
        if (since < 0.7) this.ring(cx + x, cy + y, 6 + since * 18, 1 - since / 0.7);
      } else {
        const k = edge / Math.max(Math.abs(x), Math.abs(y));
        const dist = Math.hypot(rx, rz) / S;
        this.arrow(cx + x * k, cy + y * k, a, Math.max(0.5, Math.min(1, 1.15 - dist / 120)) * (0.7 + 0.3 * pulse), since < 0.5);
      }
    }

    // capture points: always visible, clamped to the edge when out of range
    (view.flags ?? []).forEach((f, i) => {
      const rx = (f.x - me.x) * S, rz = (f.z - me.z) * S;
      let x = rx * cos - rz * sin, y = rx * sin + rz * cos;
      const m = Math.max(Math.abs(x), Math.abs(y));
      if (m > edge) { x = (x / m) * edge; y = (y / m) * edge; }
      c.fillStyle = f.owner < 0 ? '#b4bcc6' : TEAMS[f.owner as TeamId].css;
      c.strokeStyle = 'rgba(0,0,0,.8)'; c.lineWidth = 3;
      c.beginPath(); c.arc(cx + x, cy + y, 13, 0, TAU); c.fill(); c.stroke();
      c.fillStyle = '#111'; c.font = 'bold 16px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText('ABC'[i] ?? '?', cx + x, cy + y + 1);
    });

    // ping markers: diamonds, clamped to the edge
    for (const mk of view.marks ?? []) {
      const rx = (mk.x - me.x) * S, rz = (mk.z - me.z) * S;
      let x = rx * cos - rz * sin, y = rx * sin + rz * cos;
      const m = Math.max(Math.abs(x), Math.abs(y));
      if (m > edge) { x = (x / m) * edge; y = (y / m) * edge; }
      c.fillStyle = mk.enemy ? '#ff4a3a' : '#ffd23a';
      c.strokeStyle = 'rgba(0,0,0,.85)'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(cx + x, cy + y - 9); c.lineTo(cx + x + 7, cy + y); c.lineTo(cx + x, cy + y + 9); c.lineTo(cx + x - 7, cy + y); c.closePath(); c.fill(); c.stroke();
    }

    // you
    c.fillStyle = '#ffffff';
    c.beginPath(); c.moveTo(cx, cy - 9); c.lineTo(cx - 6, cy + 7); c.lineTo(cx + 6, cy + 7); c.closePath(); c.fill();
  }

  private dot(x: number, y: number, color: string, yaw: number, myYaw: number, alpha: number): void {
    const c = this.ctx;
    c.globalAlpha = alpha;
    c.fillStyle = color;
    c.beginPath(); c.arc(x, y, 5, 0, TAU); c.fill();
    // facing direction, rotated into radar space
    const wx = -Math.sin(yaw), wz = -Math.cos(yaw);
    const cos = Math.cos(myYaw), sin = Math.sin(myYaw);
    c.strokeStyle = '#fff'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + (wx * cos - wz * sin) * 12, y + (wx * sin + wz * cos) * 12); c.stroke();
    c.globalAlpha = 1;
  }

  private ring(x: number, y: number, r: number, alpha: number): void {
    const c = this.ctx;
    c.globalAlpha = Math.max(0, alpha) * 0.8;
    c.strokeStyle = '#ff5a4a'; c.lineWidth = 2;
    c.beginPath(); c.arc(x, y, r, 0, TAU); c.stroke();
    c.globalAlpha = 1;
  }

  /** Triangle on the map edge pointing outwards (angle `a`) towards an out-of-range enemy. */
  private arrow(x: number, y: number, a: number, alpha: number, flash: boolean): void {
    const c = this.ctx;
    c.save();
    c.translate(x, y);
    c.rotate(a);
    c.scale(1.5, 1.5);
    c.globalAlpha = alpha;
    c.fillStyle = flash ? '#ffffff' : '#ff4a3a';
    c.strokeStyle = 'rgba(0,0,0,.7)'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(12, 0); c.lineTo(-7, -9); c.lineTo(-3, 0); c.lineTo(-7, 9); c.closePath();
    c.stroke(); c.fill();
    c.restore();
  }

  /** Rotating radar sweep with a fading trail. */
  private drawSweep(cx: number, cy: number, angle: number): void {
    const c = this.ctx;
    const r = cx * 1.5;
    c.save();
    c.beginPath(); c.rect(0, 0, cx * 2, cy * 2); c.clip();
    const conic = (c as CanvasRenderingContext2D & { createConicGradient?: (a: number, x: number, y: number) => CanvasGradient }).createConicGradient;
    if (conic) {
      const g = conic.call(c, angle - 1.1, cx, cy);
      g.addColorStop(0, 'rgba(80,255,140,0)');
      g.addColorStop(1 / TAU * 1.1, 'rgba(80,255,140,.32)');
      g.addColorStop(1 / TAU * 1.1 + 0.0001, 'rgba(80,255,140,0)');
      c.fillStyle = g;
      c.fillRect(0, 0, cx * 2, cy * 2);
    }
    c.strokeStyle = 'rgba(120,255,170,.85)'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r); c.stroke();
    c.strokeStyle = 'rgba(120,255,170,.25)'; c.lineWidth = 1;
    for (const rr of [cx * 0.33, cx * 0.66, cx * 0.99]) { c.beginPath(); c.arc(cx, cy, rr, 0, TAU); c.stroke(); }
    c.restore();
  }

  private drawJammed(time: number): void {
    const c = this.ctx, w = this.canvas.width, h = this.canvas.height;
    c.fillStyle = '#0a0d12'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) {
      c.fillStyle = `rgba(255,255,255,${Math.random() * 0.45})`;
      c.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 14, 1 + Math.random() * 2);
    }
    const y = ((time * 90) % (h + 40)) - 20;
    c.fillStyle = 'rgba(255,255,255,.1)'; c.fillRect(0, y, w, 14);
    c.fillStyle = '#ff6a4a'; c.font = 'bold 30px system-ui, sans-serif'; c.textAlign = 'center';
    c.fillText('JAMMED', w / 2, h / 2 + 10);
  }
}
