import type { CmdTuple } from '@shared/protocol';
import { stepMove } from '@shared/sim';
import { clamp, wrapAngle } from '@shared/math';
import type { Player } from '../Player';

const CMD_RATE = 62; // commands/second a client may send (60 Hz + slack)
const BUCKET = 45; // ~0.7 s of burst, so a WiFi hiccup doesn't make the server drop inputs

/** Re-simulate client input commands authoritatively. Over-rate commands are dropped (anti speed-hack). */
export function applyCommands(p: Player, cmds: CmdTuple[], now: number): void {
  p.tokens = Math.min(BUCKET, p.tokens + ((now - p.lastRefill) / 1000) * CMD_RATE);
  p.lastRefill = now;
  for (const [seq, f, s, j, yaw, pitch, cr, ln, sp] of cmds) {
    if (seq <= p.lastSeq) continue;
    p.lastSeq = seq;
    if (f !== 0 || s !== 0 || j === 1 || Math.abs(yaw - p.yaw) > 1e-3 || Math.abs(pitch - p.pitch) > 1e-3) p.lastActive = now;
    if (p.tokens < 1) { p.room.ac?.onDroppedCommands(p, 1, now); continue; }
    if (!p.alive) continue;
    p.tokens--;
    const wy = wrapAngle(yaw);
    p.room.ac?.onCommand(p, wy, clamp(pitch, -1.55, 1.55), now);
    const wasSprinting = p.spr;
    stepMove(p, { f, s, j: j === 1, yaw: wy, c: cr === 1, l: ln ?? 0, sp: sp === 1 }, p.room.map);
    if (wasSprinting && !p.spr) p.sprintEnd = now;
    p.yaw = wy;
    p.pitch = clamp(pitch, -1.55, 1.55);
  }
}
