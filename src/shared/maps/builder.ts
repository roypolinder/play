import type { MapBox, MapDef, MapId, Material, Spawn } from './types';

/** Small helper for describing arenas with axis-aligned boxes. */
export class MapBuilder {
  readonly boxes: MapBox[] = [];
  readonly spawns: Spawn[] = [];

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

  /** Wall along x at depth `z`, optionally with a doorway of `gap` metres at `gapAt` (offset from cx). */
  wallX(cx: number, z: number, w: number, h: number, mat: Material, gap = 0, gapAt = 0, y0 = 0): this {
    if (!gap) return this.block(cx, z, w, 1, h, y0, mat);
    const left = cx - w / 2, right = cx + w / 2, g0 = cx + gapAt - gap / 2, g1 = cx + gapAt + gap / 2;
    if (g0 > left) this.add(left, y0, z - 0.5, g0, y0 + h, z + 0.5, mat);
    if (g1 < right) this.add(g1, y0, z - 0.5, right, y0 + h, z + 0.5, mat);
    return this;
  }

  wallZ(x: number, cz: number, d: number, h: number, mat: Material, gap = 0, gapAt = 0, y0 = 0): this {
    if (!gap) return this.block(x, cz, 1, d, h, y0, mat);
    const near = cz - d / 2, far = cz + d / 2, g0 = cz + gapAt - gap / 2, g1 = cz + gapAt + gap / 2;
    if (g0 > near) this.add(x - 0.5, y0, near, x + 0.5, y0 + h, g0, mat);
    if (g1 < far) this.add(x - 0.5, y0, g1, x + 0.5, y0 + h, far, mat);
    return this;
  }

  /**
   * Walk-in building with a flat walkable roof. `doors` lists sides with a doorway ('n' = -z, 's' = +z, 'w' = -x, 'e' = +x).
   * Roof is reachable via `stairsSide` (three 1.2 m steps, jumpable one by one).
   */
  building(cx: number, cz: number, w: number, d: number, h: number, wallMat: Material, roofMat: Material, doors: ('n' | 's' | 'w' | 'e')[], stairsSide: 'n' | 's' | 'w' | 'e' | null): this {
    const hasDoor = (s: 'n' | 's' | 'w' | 'e') => doors.includes(s);
    this.wallX(cx, cz - d / 2, w, h, wallMat, hasDoor('n') ? 3 : 0);
    this.wallX(cx, cz + d / 2, w, h, wallMat, hasDoor('s') ? 3 : 0);
    this.wallZ(cx - w / 2, cz, d, h, wallMat, hasDoor('w') ? 3 : 0);
    this.wallZ(cx + w / 2, cz, d, h, wallMat, hasDoor('e') ? 3 : 0);
    this.block(cx, cz, w + 1, d + 1, 0.4, h, roofMat);
    if (stairsSide) {
      const horizontal = stairsSide === 'n' || stairsSide === 's';
      const dir = stairsSide === 'n' || stairsSide === 'w' ? -1 : 1;
      for (let i = 0; i < 3; i++) {
        const off = (horizontal ? d : w) / 2 + 0.5 + (2 - i) * 1.5 + 0.75 + 0.5;
        const len = horizontal ? 4 : 4;
        if (horizontal) this.block(cx, cz + dir * off, len, 1.5, 1.2 * (i + 1), 0, roofMat);
        else this.block(cx + dir * off, cz, 1.5, len, 1.2 * (i + 1), 0, roofMat);
      }
    }
    return this;
  }

  /** Spawn at (x, z) facing the arena centre. */
  spawn(x: number, z: number): this {
    this.spawns.push({ x, z, yaw: Math.atan2(x, z) });
    return this;
  }

  build(id: MapId, name: string, blurb: string): MapDef {
    return { id, name, blurb, half: this.half, boxes: this.boxes, spawns: this.spawns };
  }
}
