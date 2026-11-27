import { boxes, HALF } from '@shared/map';
import type { TeamId } from '@shared/teams';
import { TEAMS } from '@shared/teams';

export interface MinimapPlayer { x: number; z: number; yaw: number; team: TeamId; ghost: boolean; alive: boolean }

const S = 5; // pixels per metre

/** Rotating radar. Teammates always show; enemies only while your team's UAV is up (unless they run Ghost). */
export class Minimap {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly map: HTMLCanvasElement;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    this.map = document.createElement('canvas');
    this.map.width = this.map.height = HALF * 2 * S;
    const g = this.map.getContext('2d') as CanvasRenderingContext2D;
    g.fillStyle = '#18202a'; g.fillRect(0, 0, this.map.width, this.map.height);
    for (const b of boxes) {
      g.fillStyle = b.y1 - b.y0 > 4 ? '#6b7a8c' : b.y1 > 2 ? '#47566a' : '#34414f';
      g.fillRect((b.x0 + HALF) * S, (b.z0 + HALF) * S, (b.x1 - b.x0) * S, (b.z1 - b.z0) * S);
    }
  }

  draw(me: { x: number; z: number; yaw: number }, myTeam: TeamId, players: Iterable<MinimapPlayer>, uav: boolean): void {
    const c = this.ctx, w = this.canvas.width, h = this.canvas.height;
    c.clearRect(0, 0, w, h);
    c.save();
    c.translate(w / 2, h / 2);
    c.rotate(me.yaw);
    c.translate(-(me.x + HALF) * S, -(me.z + HALF) * S);
    c.drawImage(this.map, 0, 0);
    for (const p of players) {
      if (!p.alive) continue;
      const friendly = p.team === myTeam;
      if (!friendly && (!uav || p.ghost)) continue;
      c.fillStyle = TEAMS[p.team].css;
      c.beginPath(); c.arc((p.x + HALF) * S, (p.z + HALF) * S, 5, 0, 7); c.fill();
      c.strokeStyle = '#fff'; c.lineWidth = 2; c.beginPath();
      c.moveTo((p.x + HALF) * S, (p.z + HALF) * S);
      c.lineTo((p.x + HALF) * S - Math.sin(p.yaw) * 12, (p.z + HALF) * S - Math.cos(p.yaw) * 12);
      c.stroke();
    }
    c.restore();
    c.fillStyle = '#ffffff';
    c.beginPath(); c.moveTo(w / 2, h / 2 - 9); c.lineTo(w / 2 - 6, h / 2 + 7); c.lineTo(w / 2 + 6, h / 2 + 7); c.closePath(); c.fill();
  }
}
