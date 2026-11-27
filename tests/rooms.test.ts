import { describe, expect, it } from 'vitest';
import { MAP_IDS } from '@shared/maps';
import { RoomManager } from '../src/server/game/RoomManager';
import { parseClientMessage } from '../src/server/net/parse';

describe('rooms and maps', () => {
  it('a fixed-map room never rotates', () => {
    const room = new RoomManager(5).getOrCreate('a', 'dustbowl')!;
    expect(room.map.id).toBe('dustbowl');
    expect(room.advanceMap()).toBe(false);
    expect(room.map.id).toBe('dustbowl');
  });
  it('a rotating room visits every map before repeating', () => {
    const room = new RoomManager(5).getOrCreate('b', 'rotate')!;
    const seen = new Set([room.map.id]);
    for (let i = 1; i < MAP_IDS.length; i++) { expect(room.advanceMap()).toBe(true); seen.add(room.map.id); }
    expect(seen.size).toBe(MAP_IDS.length);
  });
  it('respects the room cap', () => {
    const rm = new RoomManager(1);
    expect(rm.getOrCreate('x')).not.toBeNull();
    expect(rm.getOrCreate('y')).toBeNull();
  });
});

describe('parse', () => {
  it('keeps analog values but clamps them', () => {
    const m = parseClientMessage(JSON.stringify({ t: 'c', c: [[1, 0.5, -3, 0, 0, 0], [2, 'x', 0, 0, 0, 0]] }));
    expect(m && m.t === 'c' && m.c).toEqual([[1, 0.5, -1, 0, 0, 0]]);
  });
  it('rejects malformed messages', () => {
    for (const bad of ['', '[]', '{"t":"nope"}', '{"t":"f","yaw":"a","pitch":0}', '{"t":"w","i":2}']) expect(parseClientMessage(bad)).toBeNull();
  });
});
