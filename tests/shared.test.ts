import { describe, expect, it } from 'vitest';
import { boxes, SPAWNS } from '@shared/map';
import { castMap, lookDir, newMoveState, rayAABB, stepGrenade, stepMove } from '@shared/sim';
import { PLAYER } from '@shared/constants';
import { DEFAULT_CLASSES, effectiveStats, sanitizeLoadout } from '@shared/loadout';
import { WEAPONS } from '@shared/weapons';

describe('map', () => {
  it('has no spawn inside geometry', () => {
    for (const s of SPAWNS) {
      const bad = boxes.some((b) => s.x + PLAYER.r > b.x0 && s.x - PLAYER.r < b.x1 && PLAYER.h > b.y0 && 0 < b.y1 && s.z + PLAYER.r > b.z0 && s.z - PLAYER.r < b.z1);
      expect(bad, `spawn ${s.x},${s.z}`).toBe(false);
    }
  });
});

describe('movement', () => {
  it('is deterministic', () => {
    const a = newMoveState(0, 0, 30), b = newMoveState(0, 0, 30);
    a.og = b.og = true;
    for (let i = 0; i < 120; i++) { stepMove(a, { f: 1, s: 0.0, j: i % 40 === 0, yaw: 0.3 }); stepMove(b, { f: 1, s: 0.0, j: i % 40 === 0, yaw: 0.3 }); }
    expect(a).toEqual(b);
  });
  it('collides with the centre block', () => {
    const s = newMoveState(-14, 0, 0);
    s.og = true;
    for (let i = 0; i < 180; i++) stepMove(s, { f: 0, s: 1, j: false, yaw: 0 });
    expect(s.x).toBeLessThan(-9); // stopped by the step block at x=-9
  });
  it('speed multiplier scales velocity', () => {
    const slow = newMoveState(0, 0, 30), fast = newMoveState(0, 0, 30);
    slow.og = fast.og = true; slow.spd = 0.5; fast.spd = 1;
    for (let i = 0; i < 60; i++) { stepMove(slow, { f: 1, s: 0, j: false, yaw: 0 }); stepMove(fast, { f: 1, s: 0, j: false, yaw: 0 }); }
    expect(Math.abs(fast.vz)).toBeGreaterThan(Math.abs(slow.vz) * 1.9);
  });
});

describe('rays', () => {
  it('hits and misses boxes', () => {
    expect(rayAABB(0, 0, 0, 1, 0, 0, 5, -1, -1, 6, 1, 1)).toBeCloseTo(5);
    expect(rayAABB(0, 5, 0, 1, 0, 0, 5, -1, -1, 6, 1, 1)).toBe(-1);
  });
  it('is blocked by the floor and walls', () => {
    const [dx, dy, dz] = lookDir(0, -0.5);
    expect(castMap(0, 1.6, 30, dx, dy, dz, 100)).toBeLessThan(5);
  });
});

describe('grenades', () => {
  it('bounces, loses energy and stays in the arena', () => {
    const g = { x: 0, y: 1.6, z: 30, vx: 0, vy: 3, vz: -12 };
    for (let i = 0; i < 300; i++) stepGrenade(g, 1 / 60);
    expect(g.y).toBeGreaterThanOrEqual(0.11);
    expect(Math.hypot(g.vx, g.vz)).toBeLessThan(1);
    expect(Math.abs(g.z)).toBeLessThan(40);
  });
});

describe('loadouts', () => {
  it('repairs hostile input', () => {
    const l = sanitizeLoadout({ primary: '__proto__', att: ['reddot', 'reddot', 'foregrip', 'extmag', 'nope'], secondary: 'raider', lethal: 'constructor', perks: ['x', 5, null], name: '<b>x</b>' });
    expect(l.primary).toBe('raider');
    expect(l.secondary).toBe('p45');
    expect(l.att).toEqual(['reddot', 'foregrip']);
    expect(l.lethal).toBe('frag');
    expect(l.perks).toHaveLength(3);
    expect(l.name).not.toMatch(/[<>]/);
  });
  it('rejects attachments the weapon cannot take', () => {
    expect(sanitizeLoadout({ ...DEFAULT_CLASSES[2], att: ['suppressor', 'extmag'] }).att).toEqual([]); // sniper
  });
  it('applies attachments and perks to stats', () => {
    const base = WEAPONS.raider;
    const s = effectiveStats('raider', ['extmag', 'fastmag'], ['fasthands']);
    expect(s.mag).toBe(Math.round(base.mag * 1.5));
    expect(s.reload).toBeLessThan(base.reload);
    expect(base.mag).toBe(30); // base data untouched
  });
  it('all default classes are valid as-is', () => {
    for (const c of DEFAULT_CLASSES) expect(sanitizeLoadout(c)).toEqual(c);
  });
});
