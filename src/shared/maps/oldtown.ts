import { MapBuilder } from './builder';
import type { MapDef, Spawn } from './types';

/**
 * Old Town: a small village of furnished houses split into rooms, around a main street (north-south) and a cross street.
 * Made for Search & Destroy: attackers start in the south, defenders in the north. Site A is a courtyard overlooked by
 * windows on all sides, site B is the hall inside the town hall. Every house has at least two ways in.
 */
export function buildOldtown(): MapDef {
  const m = new MapBuilder(40, 'wall', 8);

  // ---------------------------------------------------------------- north-west: farmhouse, cottage, shed, courtyard (site A)
  // Farmhouse: bedroom (west) | kitchen (east)
  m.house(-34, -34, -22, -24, { n: [['w', -31], ['w', -25]], s: [['w', -31], ['d', -25]], w: [['w', -29]], e: [['d', -30]] }, { lamps: [[-31, -29], [-25, -29]] });
  m.hwall(-28, -33.85, -28, -24.15, 3.2, 'wall', [['d', -29]]);
  m.furn('bedDouble', -31, -32.77, 0);
  m.furn('sideTable', -32.9, -33.64, 0);
  m.furn('bookcaseOpen', -33.61, -26.2, 1);
  m.deco('rugRectangle', -31, -29.4, 0);
  for (const x of [-27.44, -26.62, -25.8]) m.furn('kitchenCabinet', x, -33.42, 0);
  m.furn('kitchenStove', -24.98, -33.42, 0);
  m.furn('kitchenFridgeLarge', -22.65, -33.46, 0);
  m.furn('table', -25, -28.6, 0);
  m.deco('chair', -25.4, -27.9, 2);
  m.deco('chair', -24.6, -29.3, 0);
  m.soft(-31, -29.4, 2.4, 1.7);

  // Cottage: storage (north) | living room (south)
  m.house(-18, -34, -8, -26, { n: [['w', -15], ['w', -11]], s: [['w', -16], ['d', -12]], w: [['d', -28]], e: [['d', -32], ['w', -28]] }, { lamps: [[-13, -32], [-13, -28]] });
  m.hwall(-17.85, -30, -8.15, -30, 3.2, 'wall', [['d', -13]]);
  m.furn('cardboardBoxClosed', -17.5, -33.5, 0);
  m.furn('cardboardBoxClosed', -16.85, -33.5, 1);
  m.furn('bookcaseClosedWide', -10, -33.61, 0);
  m.furn('loungeSofa', -14.5, -26.54, 2);
  m.furn('cabinetTelevision', -15, -29.61, 0);
  m.deco('televisionModern', -15, -29.61, 0, 0.59);
  m.furn('tableCoffee', -15, -28.1, 0);
  m.deco('rugRound', -15, -28.1, 0);
  m.deco('pottedPlant', -8.6, -26.6, 0);
  m.soft(-14.5, -27.9, 3, 1.9);

  // Shed on the west edge of the courtyard
  m.house(-36, -20, -31, -12, { n: [['w', -33.5]], s: [['w', -33.5]], e: [['d', -16]] }, { h: 3 });
  m.prop('pallets', -34.6, -18.4);
  m.furn('cardboardBoxClosed', -34.8, -13.2, 0);

  // Courtyard (site A) cover
  m.prop('sandbags', -20, -11.2);
  m.prop('barrel', -23.2, -17.6);
  m.prop('barrel', -16.8, -18.4);
  m.prop('pallets', -26.5, -13.5);
  m.block(-13.5, -15, 0.5, 3, 1.1, 0, 'concrete');
  m.prop('jersey', -28.5, -21, 1);
  m.fence(-30, -8, -22, -8);

  // ---------------------------------------------------------------- north-east: town hall (site B in its hall) and yard
  m.house(10, -30, 30, -14, {
    n: [['w', 15], ['w', 25]], s: [['d', 14], ['w', 18], ['w', 22], ['d', 26]], w: [['w', -26], ['d', -18]], e: [['d', -26], ['w', -18]],
  }, { h: 3.6, lamps: [[15, -26], [25, -26], [16, -18], [24, -18]] });
  m.hwall(10.15, -22, 29.85, -22, 3.6, 'wall', [['d', 14], ['d', 26]]);
  m.hwall(20, -29.85, 20, -22.15, 3.6, 'wall', [['d', -26]]);
  m.furn('bookcaseClosedWide', 20, -21.61, 0);
  m.furn('table', 20, -15.1, 2);
  m.deco('pottedPlant', 10.7, -14.7, 0);
  m.deco('pottedPlant', 29.3, -14.7, 0);
  m.furn('desk', 15, -29.48, 0);
  m.deco('chairDesk', 15, -28.6, 2);
  m.furn('bookcaseOpen', 10.39, -23.6, 1);
  m.deco('rugRectangle', 15, -26, 0);
  m.furn('cardboardBoxClosed', 27.6, -29.5, 0);
  m.furn('cardboardBoxClosed', 28.3, -29.5, 1);
  m.furn('cardboardBoxClosed', 28.3, -28.85, 0);
  // hall
  m.block(16, -19.5, 1.2, 1.2, 1.2, 0, 'crate');
  m.block(24.2, -17, 1.2, 1.2, 1.2, 0, 'crate');
  // office
  m.soft(15, -26, 2.8, 2);
  // storage
  m.prop('pallets', 23.5, -28.6);
  // yard in front of the town hall
  m.prop('jersey', 13, -10);
  m.prop('barrel', 22, -11);
  m.prop('tires', 27, -9.5);
  m.fence(31, -12, 38, -12);
  m.block(34.5, -27, 3, 5, 2.2, 0, 'crate');

  // ---------------------------------------------------------------- south-west: family house, narrow house
  m.house(-32, 10, -20, 20, { n: [['w', -29], ['d', -23]], s: [['d', -29], ['w', -23]], w: [['w', 15]], e: [['w', 13], ['d', 17]] }, { lamps: [[-29, 15], [-23, 15]] });
  m.hwall(-26, 10.15, -26, 19.85, 3.2, 'wall', [['d', 15]]);
  m.furn('loungeSofa', -31.46, 12.6, 1);
  m.furn('cabinetTelevision', -26.39, 12.6, 3);
  m.deco('televisionModern', -26.39, 12.6, 3, 0.59);
  m.deco('rugRectangle', -29, 12.6, 1);
  m.deco('lampRoundFloor', -31.4, 18.8, 0);
  for (const x of [-25.44, -24.62]) m.furn('kitchenCabinet', x, 10.58, 0);
  m.furn('kitchenStove', -21.5, 10.58, 0);
  m.furn('kitchenFridgeLarge', -20.54, 11.6, 3);
  m.furn('table', -23, 16, 0);
  m.deco('chair', -23.4, 16.7, 2);
  m.deco('chair', -22.6, 15.3, 0);
  m.soft(-29, 12.6, 2.4, 2.8);

  m.house(-16, 12, -8, 24, { n: [['d', -12]], s: [['w', -14], ['d', -10]], w: [['w', 15], ['w', 21]], e: [['d', 15], ['w', 21]] }, { lamps: [[-12, 15], [-12, 21]] });
  m.hwall(-15.85, 18, -8.15, 18, 3.2, 'wall', [['d', -12]]);
  m.furn('bedSingle', -15.31, 16.78, 2);
  m.furn('bookcaseOpen', -8.39, 17.2, 3);
  m.deco('rugRound', -12.4, 15.2, 0);
  m.furn('bathtub', -14.99, 23.45, 2);
  m.deco('toilet', -9.4, 18.6, 0);
  m.furn('washer', -8.52, 23.45, 3);
  m.soft(-12.4, 15.2, 1.6, 1.6);
  m.fence(-32, 22.5, -26, 22.5);

  // ---------------------------------------------------------------- south-east: bunk house, corner house
  m.house(8, 8, 20, 18, { n: [['w', 11], ['d', 17]], s: [['d', 11], ['w', 17]], w: [['w', 10], ['d', 13], ['w', 16]], e: [['w', 13]] }, { lamps: [[11, 13], [17, 13]] });
  m.hwall(14, 8.15, 14, 17.85, 3.2, 'wall', [['d', 13]]);
  m.furn('bedBunk', 8.69, 16.82, 0);
  m.furn('desk', 11, 8.52, 0);
  m.deco('chairDesk', 11, 9.4, 2);
  m.furn('tableRound', 17, 13, 0);
  m.deco('chair', 17, 12.0, 0);
  m.deco('chair', 17, 14.0, 2);
  for (const z of [9.0, 9.82, 10.64]) m.furn('kitchenCabinet', 19.42, z, 3);

  m.house(24, 10, 34, 22, { n: [['w', 27], ['d', 31]], s: [['d', 27], ['w', 31]], w: [['d', 13], ['w', 19]], e: [['w', 13], ['w', 19]] }, { lamps: [[29, 13], [29, 19]] });
  m.hwall(24.15, 16, 33.85, 16, 3.2, 'wall', [['d', 29]]);
  m.block(26, 12, 1.2, 1.2, 1.2, 0, 'crate');
  m.block(26, 12, 0.9, 0.9, 0.9, 1.2, 'crate');
  m.prop('pallets', 32.4, 14.2);
  m.furn('loungeSofa', 31.5, 21.46, 2);
  m.furn('tableCoffee', 31.5, 20.0, 0);
  m.furn('bookcaseOpen', 24.39, 20.9, 1);
  m.deco('rugRectangle', 30.5, 19.6, 0);
  m.soft(30.5, 19.4, 3.6, 2.6);
  m.fence(24, 26, 34, 26);

  // ---------------------------------------------------------------- streets
  m.block(0, 0, 3, 3, 0.9, 0, 'concrete');          // fountain at the crossing
  m.block(-2.6, 11, 2, 4.4, 1.5, 0, 'metal');       // parked cars
  m.block(2.6, -11, 2, 4.4, 1.5, 0, 'metal');
  m.block(-2.6, -27, 2, 4.4, 1.5, 0, 'metal');
  m.prop('jersey', 0, 22);
  m.prop('jersey', 0, -21);
  m.prop('barrel', -14, 1.2);
  m.prop('barrel', 14.5, -1);
  m.prop('sandbags', -25, 0.5);
  m.prop('sandbags', 25, -0.5);
  m.prop('tires', 6, 27);
  m.prop('lamp', -5.2, -18);
  m.prop('lamp', 5.2, 18);
  m.prop('lamp', -5.2, 30);
  m.prop('lamp', 5.2, -33);

  // ---------------------------------------------------------------- spawns
  const north = Math.PI; // facing +z (south)
  const attack: Spawn[] = [-28, -20, -10, -3, 3, 10, 20, 28].map((x, i) => ({ x, z: 34 + (i % 2) * 2, yaw: 0 }));
  const defend: Spawn[] = [-30, -20, -12, -4, 4, 12, 20, 32].map((x, i) => ({ x, z: -36.5 + (i % 2) * 1.5, yaw: north }));
  m.spawns.push(...attack, ...defend);
  m.spawn(-37.5, 0).spawn(37.5, 3).spawn(-6, 34).spawn(36, -8);
  m.snd = { attack, defend, sites: [{ name: 'A', x: -20, z: -15.5, r: 3.5 }, { name: 'B', x: 20, z: -18, r: 3 }] };

  return m.build('oldtown', 'Old Town', 'A village of furnished houses, rooms and narrow alleys. Built for Search & Destroy: take it slow.');
}
