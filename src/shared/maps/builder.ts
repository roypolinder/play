import { furnSize } from './furniture';
import type { Decor, MapBox, MapDef, MapId, MapLight, Material, PropKind, SndDef, SoftZone, Spawn } from './types';

type Side = 'n' | 's' | 'w' | 'e';
/** A hole in a wall: `at` is the offset of its centre along the wall, from the wall's centre. */
interface Opening { at: number; width: number; y0: number; y1: number }
/** Opening for `room()`: a door or a window at absolute coordinate `at` along the wall. */
export type Hole = ['d' | 'w', number];

export const DOOR_W = 3;
export const WINDOW = { w: 1.8, sill: 1.05, top: 2.25 } as const;

/** Small helper for describing arenas with axis-aligned boxes. */
export class MapBuilder {
  readonly boxes: MapBox[] = [];
  readonly spawns: Spawn[] = [];
  readonly zones: SoftZone[] = [];
  readonly lights: MapLight[] = [];
  readonly decor: Decor[] = [];
  snd: SndDef | undefined;

  constructor(readonly half: number, wallMat: Material = 'wall', wallHeight = 9) {
    const h = half;
    this.block(0, -h - 0.5, 2 * h + 2, 1, wallHeight, 0, wallMat);
    this.block(0, h + 0.5, 2 * h + 2, 1, wallHeight, 0, wallMat);
    this.block(-h - 0.5, 0, 1, 2 * h, wallHeight, 0, wallMat);
    this.block(h + 0.5, 0, 1, 2 * h, wallHeight, 0, wallMat);
  }

  add(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: Material): this {
    this.boxes.push({ x0, y0, z0, x1, y1, z1, mat });
    return this;
  }

  /** Box centred on (cx, cz) with width w (x), depth d (z), height h, standing on y0. */
  block(cx: number, cz: number, w: number, d: number, h: number, y0 = 0, mat: Material = 'crate'): this {
    return this.add(cx - w / 2, y0, cz - d / 2, cx + w / 2, y0 + h, cz + d / 2, mat);
  }

  /** Same shape mirrored into all four quadrants. */
  quad(cx: number, cz: number, w: number, d: number, h: number, y0 = 0, mat: Material = 'crate'): this {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) this.block(sx * cx, sz * cz, w, d, h, y0, mat);
    return this;
  }

  /**
   * Wall along x (`alongX`) or z with doorways and windows. A wall is 1 m thick.
   * `c` is the centre along the wall, `at` the fixed coordinate, `len` its length.
   */
  private wall(alongX: boolean, c: number, at: number, len: number, h: number, mat: Material, openings: Opening[], y0 = 0, thick = 1): void {
    const lo = c - len / 2, hi = c + len / 2;
    const seg = (a: number, b: number, ya: number, yb: number) => {
      if (b - a < 0.05 || yb - ya < 0.05) return;
      if (alongX) this.add(a, y0 + ya, at - thick / 2, b, y0 + yb, at + thick / 2, mat);
      else this.add(at - thick / 2, y0 + ya, a, at + thick / 2, y0 + yb, b, mat);
    };
    const ops = openings.map((o) => ({ ...o, a: c + o.at - o.width / 2, b: c + o.at + o.width / 2 })).sort((p, q) => p.a - q.a);
    let cur = lo;
    for (const o of ops) {
      seg(cur, Math.max(cur, o.a), 0, h);
      seg(Math.max(lo, o.a), Math.min(hi, o.b), 0, o.y0);     // sill (none for a door)
      seg(Math.max(lo, o.a), Math.min(hi, o.b), o.y1, h);     // lintel above the opening
      cur = Math.max(cur, o.b);
    }
    seg(cur, hi, 0, h);
  }

  /** Wall along x at depth `z`, optionally with a doorway of `gap` metres at `gapAt` (offset from cx). */
  wallX(cx: number, z: number, w: number, h: number, mat: Material, gap = 0, gapAt = 0, y0 = 0): this {
    this.wall(true, cx, z, w, h, mat, gap ? [{ at: gapAt, width: gap, y0: 0, y1: h }] : [], y0);
    return this;
  }

  wallZ(x: number, cz: number, d: number, h: number, mat: Material, gap = 0, gapAt = 0, y0 = 0): this {
    this.wall(false, cz, x, d, h, mat, gap ? [{ at: gapAt, width: gap, y0: 0, y1: h }] : [], y0);
    return this;
  }

  /**
   * Walk-in building with a flat walkable roof. `doors` lists sides with a doorway ('n' = -z, 's' = +z, 'w' = -x, 'e' = +x),
   * `windows` sides with two windows you can see and shoot through. Roof is reachable via `stairsSide` (three 1.2 m steps).
   * Every building gets a ceiling lamp.
   */
  building(cx: number, cz: number, w: number, d: number, h: number, wallMat: Material, roofMat: Material, doors: Side[], stairsSide: Side | null, windows: Side[] = []): this {
    const ops = (side: Side, len: number): Opening[] => {
      const o: Opening[] = [];
      if (doors.includes(side)) o.push({ at: 0, width: DOOR_W, y0: 0, y1: h });
      if (windows.includes(side) && h > WINDOW.top + 0.3) {
        const off = Math.min(len / 2 - WINDOW.w / 2 - 0.6, Math.max(DOOR_W / 2 + WINDOW.w / 2 + 0.6, len * 0.3));
        for (const s of [-1, 1]) o.push({ at: s * off, width: WINDOW.w, y0: WINDOW.sill, y1: WINDOW.top });
      }
      return o;
    };
    this.wall(true, cx, cz - d / 2, w, h, wallMat, ops('n', w));
    this.wall(true, cx, cz + d / 2, w, h, wallMat, ops('s', w));
    this.wall(false, cz, cx - w / 2, d, h, wallMat, ops('w', d));
    this.wall(false, cz, cx + w / 2, d, h, wallMat, ops('e', d));
    this.block(cx, cz, w + 1, d + 1, 0.4, h, roofMat);
    this.lights.push({ x: cx, y: h - 0.35, z: cz, indoor: true });
    if (stairsSide) {
      const horizontal = stairsSide === 'n' || stairsSide === 's';
      const dir = stairsSide === 'n' || stairsSide === 'w' ? -1 : 1;
      for (let i = 0; i < 3; i++) {
        const off = (horizontal ? d : w) / 2 + 0.5 + (2 - i) * 1.5 + 0.75 + 0.5;
        if (horizontal) this.block(cx, cz + dir * off, 4, 1.5, 1.2 * (i + 1), 0, roofMat);
        else this.block(cx + dir * off, cz, 1.5, 4, 1.2 * (i + 1), 0, roofMat);
      }
    }
    return this;
  }

  /**
   * House-style wall from (x0, z0) to (x1, z1) (axis-aligned), 0.3 m thick. `holes` are doors (1.8 m wide, 2.3 m high)
   * and windows (1.5 m wide, sill 1.0 m, top 2.1 m) at absolute positions along the wall.
   */
  hwall(x0: number, z0: number, x1: number, z1: number, h: number, mat: Material, holes: Hole[] = []): this {
    const alongX = Math.abs(x1 - x0) >= Math.abs(z1 - z0);
    const a = alongX ? Math.min(x0, x1) : Math.min(z0, z1), b = alongX ? Math.max(x0, x1) : Math.max(z0, z1);
    const c = (a + b) / 2;
    const ops: Opening[] = holes.map(([k, at]) => (k === 'd' ? { at: at - c, width: 1.8, y0: 0, y1: 2.3 } : { at: at - c, width: 1.5, y0: 1.0, y1: 2.1 }));
    this.wall(alongX, c, alongX ? z0 : x0, b - a, h, mat, ops, 0, 0.3);
    return this;
  }

  /**
   * A house with a flat roof: outer walls of the rectangle x0..x1, z0..z1 with holes per side (positions are absolute x for
   * the n/s walls and absolute z for the w/e walls), and a ceiling light per room centre in `lamps`.
   */
  house(x0: number, z0: number, x1: number, z1: number, holes: Partial<Record<Side, Hole[]>>, o: { h?: number; mat?: Material; roof?: Material; lamps?: [number, number][] } = {}): this {
    const h = o.h ?? 3.2, mat = o.mat ?? 'wall';
    this.hwall(x0 - 0.15, z0, x1 + 0.15, z0, h, mat, holes.n ?? []);
    this.hwall(x0 - 0.15, z1, x1 + 0.15, z1, h, mat, holes.s ?? []);
    this.hwall(x0, z0 + 0.15, x0, z1 - 0.15, h, mat, holes.w ?? []);
    this.hwall(x1, z0 + 0.15, x1, z1 - 0.15, h, mat, holes.e ?? []);
    this.add(x0 - 0.3, h, z0 - 0.3, x1 + 0.3, h + 0.3, z1 + 0.3, o.roof ?? 'concrete');
    for (const [lx, lz] of o.lamps ?? [[(x0 + x1) / 2, (z0 + z1) / 2]]) this.lights.push({ x: lx, y: h - 0.3, z: lz, indoor: true });
    return this;
  }

  /** Furniture: drawn with its 3D model and colliding as a box of the model's size (see furniture.ts). */
  furn(model: string, x: number, z: number, face = 0, mat: Material = 'crate', y0 = 0): this {
    const { w, d, h } = furnSize(model, face);
    this.boxes.push({ x0: x - w / 2, y0, z0: z - d / 2, x1: x + w / 2, y1: y0 + h, z1: z + d / 2, mat, prop: 'furniture', model, face });
    return this;
  }

  /** A model without collision (rugs, plants, things standing on furniture). */
  deco(model: string, x: number, z: number, face = 0, y = 0): this {
    const { w, d, h } = furnSize(model, face);
    this.decor.push({ model, x, y, z, w, d, h, face });
    return this;
  }

  /** A detailed prop that collides as a box. `rot` 0/1: rotated by 90 degrees on the ground. */
  prop(kind: PropKind, x: number, z: number, rot: 0 | 1 = 0, y0 = 0): this {
    const [w, d, h, mat] = PROP_SIZE[kind];
    const [bw, bd] = rot ? [d, w] : [w, d];
    this.boxes.push({ x0: x - bw / 2, y0, z0: z - bd / 2, x1: x + bw / 2, y1: y0 + h, z1: z + bd / 2, mat, prop: kind, rot });
    if (kind === 'lamp') this.lights.push({ x, y: y0 + h + 0.1, z, indoor: false });
    return this;
  }

  /** Thin wooden fence / plywood wall (bullets go through it). */
  fence(x0: number, z0: number, x1: number, z1: number, h = 1.6): this {
    const alongX = Math.abs(x1 - x0) >= Math.abs(z1 - z0);
    const t = 0.18;
    if (alongX) this.boxes.push({ x0: Math.min(x0, x1), y0: 0, z0: z0 - t / 2, x1: Math.max(x0, x1), y1: h, z1: z0 + t / 2, mat: 'thin', prop: 'fence', rot: 0 });
    else this.boxes.push({ x0: x0 - t / 2, y0: 0, z0: Math.min(z0, z1), x1: x0 + t / 2, y1: h, z1: Math.max(z0, z1), mat: 'thin', prop: 'fence', rot: 1 });
    return this;
  }

  /** Footsteps are muffled inside this rectangle. */
  soft(cx: number, cz: number, w: number, d: number): this {
    this.zones.push({ x0: cx - w / 2, z0: cz - d / 2, x1: cx + w / 2, z1: cz + d / 2 });
    return this;
  }

  light(x: number, y: number, z: number, indoor = false): this { this.lights.push({ x, y, z, indoor }); return this; }

  /** Spawn at (x, z) facing the arena centre. */
  spawn(x: number, z: number): this {
    this.spawns.push({ x, z, yaw: Math.atan2(x, z) });
    return this;
  }

  build(id: MapId, name: string, blurb: string): MapDef {
    return { id, name, blurb, half: this.half, boxes: this.boxes, spawns: this.spawns, zones: this.zones, lights: this.lights, decor: this.decor, ...(this.snd ? { snd: this.snd } : {}) };
  }
}

/** Collision size of each prop: width (x), depth (z), height, material. */
export const PROP_SIZE: Record<PropKind, [number, number, number, Material]> = {
  barrel: [0.8, 0.8, 1.15, 'metal'],
  sandbags: [2.6, 0.9, 1.0, 'concrete'],
  jersey: [2.6, 0.7, 1.05, 'concrete'],
  lamp: [0.3, 0.3, 4.2, 'metal'],
  tires: [1.3, 1.3, 0.7, 'concrete'],
  fence: [2, 0.18, 1.6, 'thin'],
  pallets: [1.3, 1.1, 0.9, 'crate'],
  furniture: [1, 1, 1, 'crate'],
};
