/**
 * Sizes of the furniture models (Kenney Furniture Kit, CC0) in model units, measured from the .glb files: [x, y, z].
 * Models face +z. Collision boxes are derived from these, so the box always has the model's proportions.
 */
export const FURN_SCALE = 1.9; // metres per model unit
export const FURNITURE: Record<string, { size: [number, number, number]; scale?: number }> = {
  bathtub: { size: [1.19, 0.42, 0.56], scale: 1.45 },
  bedBunk: { size: [0.57, 0.85, 1.09] },
  bedDouble: { size: [0.96, 0.38, 1.13] },
  bedSingle: { size: [0.57, 0.37, 1.13] },
  bookcaseClosedWide: { size: [0.8, 0.79, 0.25] },
  bookcaseOpen: { size: [0.4, 0.88, 0.25] },
  cabinetTelevision: { size: [0.8, 0.31, 0.25] },
  cardboardBoxClosed: { size: [0.21, 0.28, 0.21], scale: 2.6 },
  chair: { size: [0.2, 0.47, 0.2] },
  chairDesk: { size: [0.33, 0.61, 0.31] },
  desk: { size: [0.73, 0.38, 0.39] },
  kitchenCabinet: { size: [0.43, 0.45, 0.45] },
  kitchenFridgeLarge: { size: [0.52, 0.92, 0.41] },
  kitchenStove: { size: [0.43, 0.45, 0.45] },
  lampRoundFloor: { size: [0.15, 0.86, 0.18] },
  loungeSofa: { size: [0.98, 0.46, 0.41] },
  pottedPlant: { size: [0.21, 0.65, 0.24] },
  rugRectangle: { size: [1.57, 0.01, 0.92] },
  rugRound: { size: [0.92, 0.01, 0.92] },
  sideTable: { size: [0.53, 0.38, 0.22] },
  table: { size: [0.84, 0.33, 0.45] },
  tableCoffee: { size: [0.66, 0.23, 0.4] },
  tableRound: { size: [0.69, 0.37, 0.8], scale: 1.5 },
  televisionModern: { size: [0.68, 0.45, 0.13] },
  toilet: { size: [0.31, 0.45, 0.48] },
  washer: { size: [0.39, 0.47, 0.39] },
};

/** World footprint (w along x, d along z) and height of a model turned `face` quarter turns. */
export function furnSize(model: string, face: number): { w: number; d: number; h: number } {
  const f = FURNITURE[model];
  if (!f) throw new Error(`unknown furniture model ${model}`);
  const s = f.scale ?? FURN_SCALE;
  const [x, y, z] = f.size;
  return face % 2 ? { w: z * s, d: x * s, h: y * s } : { w: x * s, d: z * s, h: y * s };
}
