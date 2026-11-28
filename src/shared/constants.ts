/** Fixed simulation step shared by client prediction and the server. */
export const DT = 1 / 60;
export const PLAYER = { r: 0.4, h: 1.8, eye: 1.62 } as const;
/** Hitboxes relative to the player's feet. */
export const HIT = { bodyHW: 0.35, bodyH: 1.45, headHW: 0.22, headTop: 1.8 } as const;
/** Stance dimensions (metres, from the feet): collision height, eye height, hitbox body top and head top. */
export const STANCE = {
  stand: { h: 1.8, eye: 1.62, body: 1.45, head: 1.8 },
  crouch: { h: 1.15, eye: 1.0, body: 0.9, head: 1.15 },
} as const;
export const CROUCH_SPEED = 0.5;
/** How far the eye moves sideways when leaning (metres) and how much the body shifts. */
export const LEAN = { dist: 0.42, body: 0.3, roll: 0.22 } as const;
export const MAX_HP = 100;
export const SNAPSHOT_HZ = 30;
export const SNAPSHOT_MS = Math.round(1000 / SNAPSHOT_HZ);
export const RESPAWN_MS = 3000;
export const SPAWN_PROTECT_MS = 2000;
export const MAX_ROOM_NAME = 16;
