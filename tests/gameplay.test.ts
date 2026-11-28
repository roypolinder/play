import { describe, expect, it } from 'vitest';
import { MAPS, type MapBox, type MapDef } from '@shared/maps';
import { newMoveState, stepMove, traceShot, isSoft, type MoveCmd } from '@shared/sim';
import { pelletPattern, recoilOffset, recoverRecoil, recoilStep } from '@shared/recoil';
import { WEAPONS, WEAPON_IDS } from '@shared/weapons';
import { CAMOS, camoUnlocked, wlevelFor, wxpForLevel, ATTACHMENT_WLEVEL } from '@shared/weaponxp';
import { applyUnlocks } from '@shared/unlocks';
import { DEFAULT_CLASSES, cloneLoadout } from '@shared/loadout';
import { cosmeticUnlocked } from '@shared/cosmetics';
import { MAX_LEVEL } from '@shared/progression';

/** An empty arena with only the given boxes (a floor is implicit at y = 0). */
const arena = (boxes: MapBox[]): MapDef => ({ ...MAPS.warehouse, boxes, zones: [], lights: [] });
const run = (map: MapDef, cmd: MoveCmd, ticks: number, s = newMoveState(0, 0, 0)) => {
  for (let i = 0; i < ticks; i++) stepMove(s, cmd, map);
  return s;
};
const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: MapBox['mat'] = 'crate'): MapBox => ({ x0, y0, z0, x1, y1, z1, mat });

describe('recoil patterns', () => {
  it('has no offset before the first shot and is deterministic', () => {
    for (const id of WEAPON_IDS) {
      const w = WEAPONS[id];
      expect(recoilOffset(w, 0)).toEqual([0, 0]);
      expect(recoilOffset(w, 7.5)).toEqual(recoilOffset(w, 7.5));
    }
  });
  it('climbs upwards during a spray and recovers when you stop', () => {
    const w = WEAPONS.raider;
    const n = 10;
    const [, pitch] = recoilOffset(w, n);
    expect(pitch).toBeGreaterThan(0.02);
    expect(recoilStep(w, 0)[1]).toBeGreaterThan(0);
    expect(recoverRecoil(w, n, 5)).toBe(0);
  });
  it('gives shotguns a fixed pellet spread', () => {
    expect(pelletPattern(8)).toEqual(pelletPattern(8));
    expect(pelletPattern(8)).toHaveLength(8);
  });
});

describe('movement: sprint, stamina, slide, mantle', () => {
  const open = arena([]);
  it('sprints faster than walking and drains stamina', () => {
    const walk = run(open, { f: 1, s: 0, j: false, yaw: 0 }, 60);
    const sprint = run(open, { f: 1, s: 0, j: false, yaw: 0, sp: true }, 60);
    expect(Math.abs(sprint.z)).toBeGreaterThan(Math.abs(walk.z) * 1.25);
    expect(sprint.st).toBeLessThan(1);
    expect(sprint.spr).toBe(true);
  });
  it('stops sprinting when stamina runs out, and only restarts after some recovery', () => {
    const s = newMoveState(0, 0, 0);
    let stopped = -1;
    for (let i = 0; i < 60 * 8 && stopped < 0; i++) { stepMove(s, { f: 1, s: 0, j: false, yaw: 0, sp: true }, open); if (!s.spr) stopped = i; }
    expect(stopped).toBeGreaterThan(60 * 5);
    run(open, { f: 1, s: 0, j: false, yaw: 0, sp: true }, 20, s);
    expect(s.spr).toBe(false);
  });
  it('slides when crouch is pressed while sprinting', () => {
    const s = run(open, { f: 1, s: 0, j: false, yaw: 0, sp: true }, 40);
    stepMove(s, { f: 1, s: 0, j: false, yaw: 0, sp: true, c: true }, open);
    expect(s.sld).toBeGreaterThan(0);
  });
  it('mantles onto a 1.8 m crate when jumping into it', () => {
    const wall = arena([box(-2, 0, -6, 2, 1.8, -2)]);
    const s = newMoveState(0, 0, 0);
    let top = 0;
    for (let i = 0; i < 70; i++) { stepMove(s, { f: 1, s: 0, j: i < 45, yaw: 0 }, wall); top = Math.max(top, s.y); }
    expect(top).toBeGreaterThan(1.75);
    expect(s.y).toBeCloseTo(1.8, 1);
  });
  it('cannot mantle a 4 m wall', () => {
    const wall = arena([box(-2, 0, -4, 2, 4, -2)]);
    const s = newMoveState(0, 0, 0);
    let top = 0;
    for (let i = 0; i < 150; i++) { stepMove(s, { f: 1, s: 0, j: true, yaw: 0 }, wall); top = Math.max(top, s.y); }
    expect(top).toBeLessThan(1.6);
  });
});

describe('bullet penetration', () => {
  it('goes through a thin fence but not through concrete', () => {
    const thin = arena([box(-1, 0, 4.9, 1, 2, 5.1, 'thin')]);
    const conc = arena([box(-1, 0, 4.5, 1, 2, 5.5, 'concrete')]);
    const a = traceShot(thin, 0, 1, 0, 0, 0, 1, 50, WEAPONS.raider.pen);
    const b = traceShot(conc, 0, 1, 0, 0, 0, 1, 50, WEAPONS.raider.pen);
    expect(a.t).toBeGreaterThan(10);
    expect(a.layers[0]?.mult ?? 1).toBeLessThan(1);
    expect(b.t).toBeLessThan(5);
  });
  it('reports soft ground zones', () => {
    const m = MAPS.warehouse;
    const z = m.zones[0];
    if (!z) return;
    expect(isSoft(m, (z.x0 + z.x1) / 2, (z.z0 + z.z1) / 2)).toBe(true);
  });
});

describe('weapon progression', () => {
  it('levels weapons from XP', () => {
    expect(wlevelFor(0)).toBe(1);
    expect(wlevelFor(wxpForLevel(5))).toBe(5);
    expect(wlevelFor(wxpForLevel(5) - 1)).toBe(4);
  });
  it('locks attachments by weapon level, not account level', () => {
    const l = cloneLoadout(DEFAULT_CLASSES[0]!);
    l.att = ['suppressor'];
    expect(applyUnlocks(l, MAX_LEVEL, {}).att).toEqual([]);
    const xp = wxpForLevel(ATTACHMENT_WLEVEL.suppressor);
    expect(applyUnlocks(l, MAX_LEVEL, { [l.primary]: { xp, kills: 0, heads: 0, longs: 0 } }).att).toEqual(['suppressor']);
  });
  it('resets locked camos and keeps earned ones', () => {
    const l = cloneLoadout(DEFAULT_CLASSES[0]!);
    l.camo = 'gold';
    expect(applyUnlocks(l, MAX_LEVEL, {}).camo).toBe('none');
    expect(applyUnlocks(l, MAX_LEVEL, { [l.primary]: { xp: 0, kills: 150, heads: 0, longs: 0 } }).camo).toBe('gold');
  });
  it('needs prestige for diamond and the elite outfit', () => {
    const p = { xp: 0, kills: 500, heads: 0, longs: 0 };
    expect(CAMOS.diamond.req.prestige).toBe(1);
    expect(camoUnlocked('diamond', p, 0)).toBe(false);
    expect(camoUnlocked('diamond', p, 1)).toBe(true);
    expect(cosmeticUnlocked('elite', MAX_LEVEL, 0)).toBe(false);
    expect(cosmeticUnlocked('elite', 1, 1)).toBe(true);
  });
});
