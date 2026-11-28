import { MapBuilder } from './builder';

/** Industrial arena: bunkers, crates and a stepped central block. */
export function buildWarehouse() {
  const m = new MapBuilder(40);

  // Centre block with steps and a cover box on top
  m.block(0, 0, 10, 10, 2.4, 0, 'concrete');
  m.block(-7, 0, 4, 10, 1.2, 0, 'concrete');
  m.block(7, 0, 4, 10, 1.2, 0, 'concrete');
  m.block(0, 0, 2, 2, 1.2, 2.4, 'metal');

  // Long cover walls
  m.block(0, -14, 16, 1, 3, 0, 'wall');
  m.block(0, 14, 16, 1, 3, 0, 'wall');
  m.block(-17, -7, 1, 10, 3, 0, 'wall');
  m.block(-17, 9, 1, 10, 3, 0, 'wall');
  m.block(17, -9, 1, 10, 3, 0, 'wall');
  m.block(17, 7, 1, 10, 3, 0, 'wall');

  // Corner bunkers + pillars
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      m.block(sx * 27, sz * 23, 10, 1, 3, 0, 'wall');
      m.block(sx * 23, sz * 27, 1, 10, 3, 0, 'wall');
      m.block(sx * 29, sz * 29, 2, 2, 1.2, 0, 'crate');
      m.block(sx * 29, sz * 29, 2, 2, 1.2, 1.2, 'crate');
      m.block(sx * 31, sz * 26, 2, 2, 1.2, 0, 'crate');
      m.block(sx * 9, sz * 22, 2, 2, 6, 0, 'metal');
    }
  }

  // Side platforms with steps
  for (const sx of [-1, 1]) {
    m.block(sx * 31, 0, 8, 8, 2.4, 0, 'concrete');
    m.block(sx * 25.5, 0, 3, 8, 1.2, 0, 'concrete');
  }

  // Scattered crates
  for (const [x, z] of [[-8, -8], [8, 8], [-8, 8], [8, -8], [-11, -20], [11, 20], [12, -22], [-12, 22]] as const) m.block(x, z, 2, 2, 1.2, 0, 'crate');
  m.block(22, 12, 2, 2, 2.4, 0, 'crate');
  m.block(-22, -12, 2, 2, 2.4, 0, 'crate');
  m.block(-24, 16, 2, 2, 1.2, 0, 'crate');
  m.block(24, -16, 2, 2, 1.2, 0, 'crate');

  // Props: barrel clusters, concrete barriers, pallets, lamps
  for (const [x, z] of [[-13, -3], [-12.1, -3.8], [-13.2, -4.1], [13, 3], [12.1, 3.8], [13.2, 4.1], [-27, -33], [27, 33]] as const) m.prop('barrel', x, z);
  m.prop('jersey', 0, -25).prop('jersey', -29, 12, 1).prop('jersey', 29, -12, 1);
  m.prop('pallets', -31, -18).prop('pallets', 31, 18).prop('tires', -6, 27).prop('tires', 20, -27);
  for (const [x, z] of [[-20, 0], [20, 0], [-14, 31], [14, -31]] as const) m.prop('lamp', x, z);
  // Thin plywood fences: cover you can be shot through
  m.fence(-7, -20, -1.5, -20).fence(1.5, -20, 7, -20).fence(-7, 20, -1.5, 20).fence(1.5, 20, 7, 20);
  // Rubber mats around the centre block muffle footsteps
  m.soft(0, -9, 12, 5).soft(0, 9, 12, 5);

  for (const [x, z] of [[35, 35], [-35, 35], [35, -35], [-35, -35], [0, 35], [0, -35], [35, 14], [-35, 14], [35, -14], [-35, -14]] as const) m.spawn(x, z);
  return m.build('warehouse', 'Warehouse', 'Industrial arena. Bunkers, crates, a stepped central block.');
}
