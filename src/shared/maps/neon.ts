import { MapBuilder } from './builder';

/** Night-time cyber grid: a three-tier pyramid, light pillars and glowing lanes. */
export function buildNeon() {
  const m = new MapBuilder(36, 'wall', 9);

  // Three-tier pyramid in the centre
  m.block(0, 0, 18, 18, 1.2, 0, 'concrete');
  m.block(0, 0, 12, 12, 1.2, 1.2, 'concrete');
  m.block(0, 0, 6, 6, 1.2, 2.4, 'concrete');
  m.block(0, 0, 2, 2, 1.2, 3.6, 'metal');

  // Light pillars on a grid
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    m.block(sx * 14, sz * 14, 2, 2, 6, 0, 'metal');
    m.block(sx * 26, sz * 8, 2, 2, 6, 0, 'metal');
    m.block(sx * 8, sz * 26, 2, 2, 6, 0, 'metal');
  }

  // Lane walls
  for (const sx of [-1, 1]) {
    m.block(sx * 22, 0, 1, 14, 3, 0, 'wall');
    m.block(0, sx * 22, 14, 1, 3, 0, 'wall');
    m.block(sx * 20, sx * 20, 8, 1, 3, 0, 'wall');
    m.block(sx * 20, -sx * 20, 1, 8, 3, 0, 'wall');
  }

  // Corner data-stacks (stepped) for high ground
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    m.block(sx * 31, sz * 31, 5, 5, 1.2, 0, 'crate');
    m.block(sx * 31, sz * 31, 3, 3, 1.2, 1.2, 'crate');
    m.block(sx * 28, sz * 31, 2.4, 2.4, 1.2, 0, 'crate');
  }

  // Low barriers
  for (const [x, z] of [[-10, 0], [10, 0], [0, -10], [0, 10]] as const) m.block(x, z, 2, 2, 1.2, 0, 'crate');

  // Holo panels: thin glass you can shoot through
  for (const sx of [-1, 1]) {
    m.block(sx * 15, 0, 0.2, 6, 2.2, 0, 'thin');
    m.block(0, sx * 15, 6, 0.2, 2.2, 0, 'thin');
  }
  // Props: barrels, barriers and light posts
  for (const [x, z] of [[-24, -24], [24, 24], [-24, 24], [24, -24]] as const) m.prop('barrel', x, z);
  m.prop('jersey', -30, 0, 1).prop('jersey', 30, 0, 1).prop('tires', 0, -30).prop('tires', 0, 30);
  for (const [x, z] of [[-11, -11], [11, 11], [-11, 11], [11, -11]] as const) m.prop('lamp', x, z);
  // Padded floor squares muffle footsteps
  m.soft(-26, 0, 6, 10).soft(26, 0, 6, 10);

  for (const [x, z] of [[-33, -17], [33, 17], [-33, 17], [33, -17], [-17, -33], [17, 33], [-17, 33], [17, -33], [0, -33], [0, 33]] as const) m.spawn(x, z);
  return m.build('neon', 'Neon Grid', 'Night-time cyber arena. A glowing pyramid and light pillars.');
}
