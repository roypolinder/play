import { MapBuilder } from './builder';

/** Arctic outpost: snow trenches, ice blocks and a central bunker. */
export function buildFrostbite() {
  const m = new MapBuilder(38, 'wall', 9);

  // Central bunker with two doors and a roof you can climb onto
  m.building(0, 0, 14, 12, 3.6, 'metal', 'metal', ['n', 's'], 'e', ['w', 'e']);
  m.block(-3, 0, 2, 2, 1.2, 0, 'crate');
  m.block(3, 1, 2, 2, 1.2, 0, 'crate');

  // Snow trenches (low berms) with gaps
  for (const sz of [-1, 1]) {
    m.block(-20, sz * 12, 16, 1.2, 1.2, 0, 'concrete');
    m.block(20, sz * 12, 16, 1.2, 1.2, 0, 'concrete');
    m.block(-9, sz * 22, 1.2, 12, 1.2, 0, 'concrete');
    m.block(9, sz * 22, 1.2, 12, 1.2, 0, 'concrete');
  }

  // Ice blocks (tall cover) and stacked pairs
  for (const [x, z] of [[-14, -4], [14, 4], [-14, 5], [14, -5], [-28, -22], [28, 22], [-28, 22], [28, -22]] as const) m.block(x, z, 3.2, 3.2, 2.4, 0, 'concrete');
  m.block(-24, 0, 3, 3, 1.2, 0, 'concrete');
  m.block(-24, 0, 3, 3, 1.2, 1.2, 'concrete');
  m.block(24, 0, 3, 3, 1.2, 0, 'concrete');
  m.block(24, 0, 3, 3, 1.2, 1.2, 'concrete');

  // Watchtower pillars and supply crates
  m.quad(30, 30, 2.4, 2.4, 6, 0, 'metal');
  m.quad(16, 28, 2.2, 2.2, 1.2, 0, 'crate');

  // Cabins on the long edges (cover with a door)
  // (two doors each, so they are no longer dead ends)
  m.building(0, -30, 10, 7, 3.6, 'wall', 'crate', ['s', 'e'], 'n', ['w']);
  m.building(0, 30, 10, 7, 3.6, 'wall', 'crate', ['n', 'w'], 's', ['e']);

  // Props: fuel barrels, supply pallets, plywood windbreaks, floodlights
  for (const [x, z] of [[-6, -14], [6, 14], [-30, -12], [30, 12], [-17, 28], [17, -28]] as const) m.prop('barrel', x, z);
  m.prop('pallets', -13, -30).prop('pallets', 13, 30).prop('jersey', -32, 6, 1).prop('jersey', 32, -6, 1);
  m.fence(-18, -18, -12, -18).fence(12, 18, 18, 18).fence(-5, -20, -5, -16).fence(5, 16, 5, 20);
  for (const [x, z] of [[-19, 0], [19, 0], [0, -19], [0, 19]] as const) m.prop('lamp', x, z);
  // Deep snow muffles footsteps
  m.soft(-26, -30, 8, 6).soft(26, 30, 8, 6).soft(-30, 30, 6, 6).soft(30, -30, 6, 6);

  for (const [x, z] of [[-34, -34], [34, -34], [-34, 34], [34, 34], [-34, 0], [34, 0], [-20, -34], [20, 34], [-20, 34], [20, -34]] as const) m.spawn(x, z);
  return m.build('frostbite', 'Frostbite', 'Arctic outpost. Snow trenches, ice blocks and a metal bunker.');
}
