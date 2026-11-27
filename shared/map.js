// Arena layout, shared by client (rendering + prediction) and server (authoritative collision).
export const HALF = 40; // arena spans -HALF..HALF on x and z
export const boxes = [];

const add = (x0, y0, z0, x1, y1, z1, mat) => boxes.push({ x0, y0, z0, x1, y1, z1, mat });
const block = (cx, cz, w, d, h, y0 = 0, mat = 'crate') =>
  add(cx - w / 2, y0, cz - d / 2, cx + w / 2, y0 + h, cz + d / 2, mat);

// Outer walls
block(0, -HALF - 0.5, 2 * HALF + 2, 1, 9, 0, 'wall');
block(0, HALF + 0.5, 2 * HALF + 2, 1, 9, 0, 'wall');
block(-HALF - 0.5, 0, 1, 2 * HALF, 9, 0, 'wall');
block(HALF + 0.5, 0, 1, 2 * HALF, 9, 0, 'wall');

// Centre block with steps and a cover box on top
block(0, 0, 10, 10, 2.4, 0, 'concrete');
block(-7, 0, 4, 10, 1.2, 0, 'concrete');
block(7, 0, 4, 10, 1.2, 0, 'concrete');
block(0, 0, 2, 2, 1.2, 2.4, 'metal');

// Long cover walls
block(0, -14, 16, 1, 3, 0, 'wall');
block(0, 14, 16, 1, 3, 0, 'wall');
block(-17, -7, 1, 10, 3, 0, 'wall');
block(-17, 9, 1, 10, 3, 0, 'wall');
block(17, -9, 1, 10, 3, 0, 'wall');
block(17, 7, 1, 10, 3, 0, 'wall');

// Corner bunkers
for (const sx of [-1, 1]) {
  for (const sz of [-1, 1]) {
    block(sx * 27, sz * 23, 10, 1, 3, 0, 'wall');
    block(sx * 23, sz * 27, 1, 10, 3, 0, 'wall');
    block(sx * 29, sz * 29, 2, 2, 1.2, 0, 'crate');
    block(sx * 29, sz * 29, 2, 2, 1.2, 1.2, 'crate');
    block(sx * 31, sz * 26, 2, 2, 1.2, 0, 'crate');
    // Pillars
    block(sx * 9, sz * 22, 2, 2, 6, 0, 'metal');
  }
}

// Side platforms with steps
for (const sx of [-1, 1]) {
  block(sx * 31, 0, 8, 8, 2.4, 0, 'concrete');
  block(sx * 25.5, 0, 3, 8, 1.2, 0, 'concrete');
}

// Scattered crates
for (const [x, z] of [[-8, -8], [8, 8], [-8, 8], [8, -8], [-11, -20], [11, 20], [12, -22], [-12, 22]]) {
  block(x, z, 2, 2, 1.2, 0, 'crate');
}
block(22, 12, 2, 2, 2.4, 0, 'crate');
block(-22, -12, 2, 2, 2.4, 0, 'crate');
block(-24, 16, 2, 2, 1.2, 0, 'crate');
block(24, -16, 2, 2, 1.2, 0, 'crate');

// Spawn points [x, z, yaw]; yaw faces the arena centre.
const sp = (x, z) => [x, z, Math.atan2(x, z)];
export const SPAWNS = [
  sp(35, 35), sp(-35, 35), sp(35, -35), sp(-35, -35),
  sp(0, 35), sp(0, -35),
  sp(35, 14), sp(-35, 14), sp(35, -14), sp(-35, -14),
];
