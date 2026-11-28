/** Fixed simulation step shared by client prediction and the server. */
export const DT = 1 / 60;
export const PLAYER = { r: 0.4, h: 1.8, eye: 1.62 } as const;
/** Hitboxes relative to the player's feet. */
export const HIT = { bodyHW: 0.35, bodyH: 1.45, headHW: 0.22, headTop: 1.8 } as const;
/**
 * Stance dimensions (metres, from the feet): collision height, eye height, top of the legs hit zone, top of the
 * chest hit zone (= bottom of the head) and head top.
 */
export const STANCE = {
  stand: { h: 1.8, eye: 1.62, legs: 0.85, body: 1.45, head: 1.8 },
  crouch: { h: 1.15, eye: 1.0, legs: 0.45, body: 0.9, head: 1.15 },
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
/** Seconds between the end of a sprint and the first shot (the gun has to come back up). */
export const SPRINT_OUT_S = 0.18;

/** Hit zones and their damage multipliers (the head multiplier is per weapon, see WeaponDef.head). */
export type HitZone = 'head' | 'chest' | 'legs';
export const ZONE_MULT = { chest: 1, legs: 0.75 } as const;
export const ZONE_IDS: readonly HitZone[] = ['head', 'chest', 'legs'];
/** A kill from further than this (metres) counts as a longshot. */
export const LONGSHOT_M = 30;
