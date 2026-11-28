import { describe, expect, it } from 'vitest';
import { MAPS, MAP_IDS, type MapDef } from '@shared/maps';
import { castMap, lookDir, newMoveState, rayAABB, stepGrenade, stepMove } from '@shared/sim';
import { PLAYER } from '@shared/constants';
import { DEFAULT_CLASSES, effectiveStats, sanitizeLoadout } from '@shared/loadout';
import { WEAPONS } from '@shared/weapons';
import { THEMES } from '../src/client/render/themes';

const W = MAPS.warehouse;
const inside = (m: MapDef, x: number, z: number) =>
  m.boxes.some((b) => x + PLAYER.r > b.x0 && x - PLAYER.r < b.x1 && PLAYER.h > b.y0 && 0 < b.y1 && z + PLAYER.r > b.z0 && z - PLAYER.r < b.z1);

describe.each(MAP_IDS)('map %s', (id) => {
  const m = MAPS[id];
  it('has a theme', () => expect(THEMES[id]).toBeDefined());
  it('has enough spawns, none inside geometry, all inside the arena', () => {
    expect(m.spawns.length).toBeGreaterThanOrEqual(8);
    for (const s of m.spawns) {
      expect(inside(m, s.x, s.z), `spawn ${s.x},${s.z}`).toBe(false);
      expect(Math.abs(s.x)).toBeLessThan(m.half);
      expect(Math.abs(s.z)).toBeLessThan(m.half);
    }
  });
  it('has all spawns connected to each other (walkable on foot)', () => {
    // 1 m grid; a cell is blocked when a box taller than a jump (1.5 m) overlaps it
    const n = Math.ceil(m.half * 2), cell = 1;
    const blocked = (i: number, j: number) => {
      const x = -m.half + (i + 0.5) * cell, z = -m.half + (j + 0.5) * cell;
      return m.boxes.some((b) => b.y0 < 1.8 && b.y1 > 1.5 && x + 0.3 > b.x0 && x - 0.3 < b.x1 && z + 0.3 > b.z0 && z - 0.3 < b.z1);
    };
    const idx = (x: number, z: number) => [Math.floor((x + m.half) / cell), Math.floor((z + m.half) / cell)] as const;
    const seen = new Set<number>();
    const [si, sj] = idx((m.spawns[0] as { x: number }).x, (m.spawns[0] as { z: number }).z);
    const stack: [number, number][] = [[si, sj]];
    while (stack.length) {
      const [i, j] = stack.pop() as [number, number];
      if (i < 0 || j < 0 || i >= n || j >= n || seen.has(i * 1000 + j) || blocked(i, j)) continue;
      seen.add(i * 1000 + j);
      stack.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]);
    }
    for (const s of m.spawns) { const [i, j] = idx(s.x, s.z); expect(seen.has(i * 1000 + j), `spawn ${s.x},${s.z} unreachable`).toBe(true); }
  });
  it('keeps players inside the arena', () => {
    const s = newMoveState(0, 0, m.spawns[0]!.z); s.og = true;
    for (let i = 0; i < 600; i++) stepMove(s, { f: 0, s: 1, j: false, yaw: 1 }, m);
    expect(Math.abs(s.x)).toBeLessThanOrEqual(m.half);
    expect(Math.abs(s.z)).toBeLessThanOrEqual(m.half);
  });
});

describe('movement', () => {
  it('is deterministic', () => {
    const a = newMoveState(0, 0, 30), b = newMoveState(0, 0, 30);
    a.og = b.og = true;
    for (let i = 0; i < 120; i++) { stepMove(a, { f: 1, s: 0, j: i % 40 === 0, yaw: 0.3 }, W); stepMove(b, { f: 1, s: 0, j: i % 40 === 0, yaw: 0.3 }, W); }
    expect(a).toEqual(b);
  });
  it('collides with the centre block', () => {
    const s = newMoveState(-14, 0, 0); s.og = true;
    for (let i = 0; i < 180; i++) stepMove(s, { f: 0, s: 1, j: false, yaw: 0 }, W);
    expect(s.x).toBeLessThan(-9);
  });
  it('speed multiplier scales velocity', () => {
    const slow = newMoveState(0, 0, 30), fast = newMoveState(0, 0, 30);
    slow.og = fast.og = true; slow.spd = 0.5;
    for (let i = 0; i < 60; i++) { stepMove(slow, { f: 1, s: 0, j: false, yaw: 0 }, W); stepMove(fast, { f: 1, s: 0, j: false, yaw: 0 }, W); }
    expect(Math.abs(fast.vz)).toBeGreaterThan(Math.abs(slow.vz) * 1.9);
  });
  it('analog input scales speed but diagonals never exceed full speed', () => {
    const half = newMoveState(0, 0, 30), diag = newMoveState(0, 0, 30), full = newMoveState(0, 0, 30);
    half.og = diag.og = full.og = true;
    for (let i = 0; i < 90; i++) {
      stepMove(half, { f: 0.5, s: 0, j: false, yaw: 0 }, W);
      stepMove(diag, { f: 1, s: 1, j: false, yaw: 0 }, W);
      stepMove(full, { f: 1, s: 0, j: false, yaw: 0 }, W);
    }
    expect(Math.hypot(half.vx, half.vz)).toBeCloseTo(Math.hypot(full.vx, full.vz) / 2, 0);
    expect(Math.hypot(diag.vx, diag.vz)).toBeLessThanOrEqual(Math.hypot(full.vx, full.vz) + 0.01);
  });
});

describe('rays', () => {
  it('hits and misses boxes', () => {
    expect(rayAABB(0, 0, 0, 1, 0, 0, 5, -1, -1, 6, 1, 1)).toBeCloseTo(5);
    expect(rayAABB(0, 5, 0, 1, 0, 0, 5, -1, -1, 6, 1, 1)).toBe(-1);
  });
  it('is blocked by the floor', () => {
    const [dx, dy, dz] = lookDir(0, -0.5);
    expect(castMap(W, 0, 1.6, 30, dx, dy, dz, 100)).toBeLessThan(5);
  });
  it('uses the given map', () => {
    // a ray along z from the centre hits the warehouse central block but not an open lane
    expect(castMap(W, 0, 1, 20, 0, 0, -1, 100)).toBeLessThan(100);
  });
});

describe('grenades', () => {
  it('bounces, loses energy and stays in the arena', () => {
    const g = { x: 0, y: 1.6, z: 30, vx: 0, vy: 3, vz: -12 };
    for (let i = 0; i < 300; i++) stepGrenade(g, 1 / 60, W);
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
    expect(sanitizeLoadout({ ...DEFAULT_CLASSES[2], att: ['suppressor', 'extmag'] }).att).toEqual([]);
  });
  it('applies attachments and perks to stats', () => {
    const s = effectiveStats('raider', ['extmag', 'fastmag'], ['fasthands']);
    expect(s.mag).toBe(Math.round(WEAPONS.raider.mag * 1.5));
    expect(s.reload).toBeLessThan(WEAPONS.raider.reload);
    expect(WEAPONS.raider.mag).toBe(30);
  });
  it('all default classes are valid as-is', () => {
    for (const c of DEFAULT_CLASSES) expect(sanitizeLoadout(c)).toEqual(c);
  });
});

import { wrapAngle as _wrap } from '@shared/math';
describe('wrapAngle', () => {
  it('is O(1) and finite for huge/odd input', () => {
    expect(Math.abs(_wrap(1e300))).toBeLessThanOrEqual(Math.PI + 1e-9);
    expect(_wrap(NaN)).toBe(0);
    expect(Math.abs(_wrap(3 * Math.PI))).toBeCloseTo(Math.PI, 6);
  });
});

import { flagPoints, FLAG_RADIUS } from '@shared/flags';
describe('domination flags', () => {
  for (const id of MAP_IDS) {
    it(`${id}: three open, well-spaced capture points`, () => {
      const map = MAPS[id];
      const f = flagPoints(map);
      expect(f).toHaveLength(3);
      for (const p of f) {
        for (const b of map.boxes) {
          if (b.y1 < 0.3 || b.y0 > 2.2) continue;
          const r = FLAG_RADIUS * 0.6;
          expect(p.x + r > b.x0 && p.x - r < b.x1 && p.z + r > b.z0 && p.z - r < b.z1).toBe(false);
        }
      }
      for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) expect(Math.hypot(f[i]!.x - f[j]!.x, f[i]!.z - f[j]!.z)).toBeGreaterThan(map.half * 0.4);
    });
  }
});
