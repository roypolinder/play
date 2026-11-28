/**
 * Bot navigation: a 0.5 m walkability grid per map and A* over it, so bots can find their way through doors and rooms
 * instead of walking straight at walls. Paths are shortened ("string pulling") so they look natural.
 */
import type { MapDef } from '@shared/maps';

const CELL = 0.5;
const CLEARANCE = 0.42; // player radius + a little
const MAX_EXPAND = 30000;

interface Grid { n: number; half: number; free: Uint8Array }
const grids = new WeakMap<MapDef, Grid>();

function grid(map: MapDef): Grid {
  let g = grids.get(map);
  if (g) return g;
  const n = Math.ceil((map.half * 2) / CELL);
  const free = new Uint8Array(n * n).fill(1);
  const lim = map.half - 0.6;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = -map.half + (i + 0.5) * CELL, z = -map.half + (j + 0.5) * CELL;
    if (Math.abs(x) > lim || Math.abs(z) > lim) free[j * n + i] = 0;
  }
  // anything between knee and head height blocks (low stuff can be stepped or mantled, but bots route around it)
  for (const b of map.boxes) {
    if (b.y0 > 1.75 || b.y1 < 0.5) continue;
    const i0 = Math.max(0, Math.floor((b.x0 - CLEARANCE + map.half) / CELL)), i1 = Math.min(n - 1, Math.floor((b.x1 + CLEARANCE + map.half) / CELL));
    const j0 = Math.max(0, Math.floor((b.z0 - CLEARANCE + map.half) / CELL)), j1 = Math.min(n - 1, Math.floor((b.z1 + CLEARANCE + map.half) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = -map.half + (i + 0.5) * CELL, z = -map.half + (j + 0.5) * CELL;
      if (x > b.x0 - CLEARANCE && x < b.x1 + CLEARANCE && z > b.z0 - CLEARANCE && z < b.z1 + CLEARANCE) free[j * n + i] = 0;
    }
  }
  g = { n, half: map.half, free };
  grids.set(map, g);
  return g;
}

const cellOf = (g: Grid, x: number, z: number): [number, number] => [
  Math.min(g.n - 1, Math.max(0, Math.floor((x + g.half) / CELL))),
  Math.min(g.n - 1, Math.max(0, Math.floor((z + g.half) / CELL))),
];
const centre = (g: Grid, i: number, j: number): { x: number; z: number } => ({ x: -g.half + (i + 0.5) * CELL, z: -g.half + (j + 0.5) * CELL });

/** Binary min-heap of (priority, value) pairs. */
class MinHeap {
  private f: number[] = [];
  private v: number[] = [];
  get size(): number { return this.f.length; }
  push(f: number, v: number): void {
    this.f.push(f); this.v.push(v);
    let c = this.f.length - 1;
    while (c > 0) {
      const p = (c - 1) >> 1;
      if ((this.f[p] as number) <= f) break;
      this.f[c] = this.f[p] as number; this.v[c] = this.v[p] as number;
      c = p;
    }
    this.f[c] = f; this.v[c] = v;
  }
  pop(): number {
    const top = this.v[0] as number;
    const lf = this.f.pop() as number, lv = this.v.pop() as number;
    const n = this.f.length;
    if (n) {
      let c = 0;
      for (;;) {
        const l = c * 2 + 1, r = l + 1;
        let m = -1, mf = lf;
        if (l < n && (this.f[l] as number) < mf) { m = l; mf = this.f[l] as number; }
        if (r < n && (this.f[r] as number) < mf) { m = r; }
        if (m < 0) break;
        this.f[c] = this.f[m] as number; this.v[c] = this.v[m] as number;
        c = m;
      }
      this.f[c] = lf; this.v[c] = lv;
    }
    return top;
  }
}

/** Is (x, z) a cell a bot can stand in? */
export function walkable(map: MapDef, x: number, z: number): boolean {
  const g = grid(map);
  const [i, j] = cellOf(g, x, z);
  return g.free[j * g.n + i] === 1;
}

/** Nearest free cell to (i, j) (spiral search), or null. */
function nearestFree(g: Grid, i: number, j: number): [number, number] | null {
  if (g.free[j * g.n + i]) return [i, j];
  for (let r = 1; r < 12; r++) {
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
      const a = i + di, b = j + dj;
      if (a >= 0 && b >= 0 && a < g.n && b < g.n && g.free[b * g.n + a]) return [a, b];
    }
  }
  return null;
}

/** Straight walk from a to b stays on free cells. */
function clearLine(g: Grid, ax: number, az: number, bx: number, bz: number): boolean {
  const d = Math.hypot(bx - ax, bz - az);
  const steps = Math.ceil(d / (CELL * 0.5));
  for (let k = 1; k < steps; k++) {
    const t = k / steps;
    const [i, j] = cellOf(g, ax + (bx - ax) * t, az + (bz - az) * t);
    if (!g.free[j * g.n + i]) return false;
  }
  return true;
}

/**
 * Path from (fx, fz) to (tx, tz) as a list of waypoints (excluding the start). Null when unreachable.
 * The target snaps to the nearest walkable cell.
 */
export function findPath(map: MapDef, fx: number, fz: number, tx: number, tz: number): { x: number; z: number }[] | null {
  const g = grid(map);
  if (clearLine(g, fx, fz, tx, tz) && walkable(map, tx, tz)) return [{ x: tx, z: tz }];
  const s0 = cellOf(g, fx, fz), t0 = cellOf(g, tx, tz);
  const s = nearestFree(g, s0[0], s0[1]), t = nearestFree(g, t0[0], t0[1]);
  if (!s || !t) return null;
  const n = g.n, start = s[1] * n + s[0], goal = t[1] * n + t[0];
  const gs = new Float32Array(n * n).fill(Infinity);
  const from = new Int32Array(n * n).fill(-1);
  const closed = new Uint8Array(n * n);
  const heap = new MinHeap();
  const push = (f: number, idx: number) => heap.push(f, idx);
  const pop = (): number => heap.pop();
  const h = (i: number, j: number) => { const dx = Math.abs(i - t[0]), dz = Math.abs(j - t[1]); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); };
  gs[start] = 0;
  push(h(s[0], s[1]), start);
  let expanded = 0, found = false;
  while (heap.size && expanded < MAX_EXPAND) {
    const cur = pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    expanded++;
    if (cur === goal) { found = true; break; }
    const ci = cur % n, cj = (cur - ci) / n;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const ni = ci + di, nj = cj + dj;
      if (ni < 0 || nj < 0 || ni >= n || nj >= n) continue;
      const k = nj * n + ni;
      if (!g.free[k] || closed[k]) continue;
      if (di && dj && (!g.free[cj * n + ni] || !g.free[nj * n + ci])) continue; // no corner cutting
      const ng = (gs[cur] as number) + (di && dj ? 1.414 : 1);
      if (ng < (gs[k] as number)) { gs[k] = ng; from[k] = cur; push(ng + h(ni, nj), k); }
    }
  }
  if (!found) return null;
  const cells: { x: number; z: number }[] = [];
  for (let c = goal; c !== -1 && c !== start; c = from[c] as number) { const i = c % n; cells.push(centre(g, i, (c - i) / n)); }
  cells.reverse();
  if (walkable(map, tx, tz)) cells.push({ x: tx, z: tz });
  // string pulling: from each point jump to the furthest one still reachable in a straight line
  const out: { x: number; z: number }[] = [];
  let ax = fx, az = fz, k = 0;
  while (k < cells.length) {
    let far = k;
    for (let m = cells.length - 1; m > k; m--) { const c = cells[m] as { x: number; z: number }; if (clearLine(g, ax, az, c.x, c.z)) { far = m; break; } }
    const p = cells[far] as { x: number; z: number };
    out.push(p);
    ax = p.x; az = p.z; k = far + 1;
  }
  return out;
}
