import { MapBuilder } from './builder';

/** Desert town: adobe huts with climbable roofs around a plaza, sandbag lines, bright noon sun. */
export function buildDustbowl() {
  const m = new MapBuilder(46, 'wall', 8);

  // Plaza fountain
  m.block(0, 0, 7, 7, 1.2, 0, 'concrete');
  m.block(0, 0, 2, 2, 2.6, 1.2, 'concrete');

  // Four huts around the plaza (doors face the plaza so they are easy to flank)
  m.building(-24, -20, 14, 12, 3.6, 'wall', 'concrete', ['e', 's'], 'w', ['n', 'e']);
  m.building(24, -20, 14, 12, 3.6, 'wall', 'concrete', ['w', 's'], 'e', ['n', 'w']);
  m.building(-24, 20, 14, 12, 3.6, 'wall', 'concrete', ['e', 'n'], 'w', ['s', 'e']);
  m.building(24, 20, 14, 12, 3.6, 'wall', 'concrete', ['w', 'n'], 'e', ['s', 'w']);

  // Market stalls (low cover) north and south of the plaza
  for (const sz of [-1, 1]) {
    for (const x of [-9, -5, 5, 9]) m.block(x, sz * 13, 2.6, 2, 1.2, 0, 'crate');
    m.block(0, sz * 18, 3, 3, 1.2, 0, 'crate');
    m.block(0, sz * 18, 3, 3, 1.2, 1.2, 'crate');
  }

  // Sandbag lines
  for (const sz of [-1, 1]) {
    m.block(-12, sz * 5, 7, 1, 1.2, 0, 'concrete');
    m.block(12, sz * 5, 7, 1, 1.2, 0, 'concrete');
  }

  // Watch pillars in the east/west lanes
  for (const sx of [-1, 1]) {
    m.block(sx * 38, -6, 3, 3, 6, 0, 'metal');
    m.block(sx * 38, 6, 3, 3, 6, 0, 'metal');
    m.block(sx * 40, 0, 3, 8, 1.2, 0, 'crate');
  }

  // Scattered cover
  for (const [x, z] of [[-38, -34], [38, -34], [-38, 34], [38, 34], [-14, -36], [14, 36], [-14, 36], [14, -36]] as const) m.block(x, z, 2.4, 2.4, 1.2, 0, 'crate');

  // Props: sandbag nests, barrels by the stalls, wooden stall fences, street lamps
  m.prop('sandbags', -24, -31).prop('sandbags', 24, 31).prop('sandbags', -31, 10, 1).prop('sandbags', 31, -10, 1);
  for (const [x, z] of [[-7, -16], [7, 16], [-15, 0.5], [15, -0.5], [-38, 27], [38, -27]] as const) m.prop('barrel', x, z);
  m.fence(-11, -9, -6, -9).fence(6, 9, 11, 9).fence(-30, 0, -30, 5).fence(30, -5, 30, 0);
  m.prop('pallets', -18, 36).prop('pallets', 18, -36).prop('tires', -30, -37).prop('tires', 30, 37);
  for (const [x, z] of [[-9, 0], [9, 0], [0, -28], [0, 28]] as const) m.prop('lamp', x, z);
  // Soft sand drifts muffle footsteps
  m.soft(-38, -24, 7, 8).soft(38, 24, 7, 8).soft(0, -34, 10, 5).soft(0, 34, 10, 5);

  for (const [x, z] of [[-43, -43], [43, -43], [-43, 43], [43, 43], [0, -43], [0, 43], [-43, 0], [43, 0], [-34, -2], [34, 2]] as const) m.spawn(x, z);
  return m.build('dustbowl', 'Dustbowl', 'Desert town. Climbable huts around a sunny plaza.');
}
