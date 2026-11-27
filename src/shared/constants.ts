/** Fixed simulation step shared by client prediction and the server. */
export const DT = 1 / 60;
export const PLAYER = { r: 0.4, h: 1.8, eye: 1.62 } as const;
/** Hitboxes relative to the player's feet. */
export const HIT = { bodyHW: 0.35, bodyH: 1.45, headHW: 0.22, headTop: 1.8 } as const;
export const MAX_HP = 100;
export const SNAPSHOT_HZ = 30;
export const SNAPSHOT_MS = Math.round(1000 / SNAPSHOT_HZ);
export const RESPAWN_MS = 3000;
export const SPAWN_PROTECT_MS = 2000;
export const MAX_ROOM_NAME = 16;
