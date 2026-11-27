import { MapBuilder } from './builder';

/** Arctic outpost: snow trenches, ice blocks and a central bunker. */
export function buildFrostbite() {
  const m = new MapBuilder(38, 'wall', 9);

  // Central bunker with two doors and a roof you can climb onto
  m.building(0, 0, 14, 12, 3.6, 'metal', 'metal', ['n', 's'], 'e');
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
  m.building(0, -30, 10, 7, 3.6, 'wall', 'crate', ['s'], 'n');
  m.building(0, 30, 10, 7, 3.6, 'wall', 'crate', ['n'], 's');

  for (const [x, z] of [[-34, -34], [34, -34], [-34, 34], [34, 34], [-34, 0], [34, 0], [-20, -34], [20, 34], [-20, 34], [20, -34]] as const) m.spawn(x, z);
  return m.build('frostbite', 'Frostbite', 'Arctic outpost. Snow trenches, ice blocks and a metal bunker.');
}
