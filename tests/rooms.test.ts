import { describe, expect, it } from 'vitest';
import { MAP_IDS } from '@shared/maps';
import { RoomManager } from '../src/server/game/RoomManager';
import { OPEN_ROOM, sanitizeSettings } from '@shared/lobby';
import { parseClientMessage } from '../src/server/net/parse';

describe('rooms and maps', () => {
  it('a fixed-map room never rotates', () => {
    const room = new RoomManager(5, 8).getOrCreate('a', OPEN_ROOM, 'dustbowl')!;
    expect(room.map.id).toBe('dustbowl');
    expect(room.advanceMap()).toBe(false);
    expect(room.map.id).toBe('dustbowl');
  });
  it('a rotating room visits every map before repeating', () => {
    const room = new RoomManager(5, 8).getOrCreate('b', OPEN_ROOM, 'rotate')!;
    const seen = new Set([room.map.id]);
    for (let i = 1; i < MAP_IDS.length; i++) { expect(room.advanceMap()).toBe(true); seen.add(room.map.id); }
    expect(seen.size).toBe(MAP_IDS.length);
  });
  it('respects the room cap', () => {
    const rm = new RoomManager(1, 8);
    expect(rm.getOrCreate('x', OPEN_ROOM)).not.toBeNull();
    expect(rm.getOrCreate('y', OPEN_ROOM)).toBeNull();
  });
});

describe('parse', () => {
  it('keeps analog values but clamps them', () => {
    const m = parseClientMessage(JSON.stringify({ t: 'c', c: [[1, 0.5, -3, 0, 0, 0], [2, 'x', 0, 0, 0, 0]] }));
    expect(m && m.t === 'c' && m.c).toEqual([[1, 0.5, -1, 0, 0, 0, 0, 0, 0]]);
  });
  it('rejects malformed messages', () => {
    for (const bad of ['', '[]', '{"t":"nope"}', '{"t":"f","yaw":"a","pitch":0}', '{"t":"w","i":2}']) expect(parseClientMessage(bad)).toBeNull();
  });
});

describe('room settings', () => {
  it('sanitises untrusted settings', () => {
    expect(sanitizeSettings(undefined, 8, 30)).toEqual({ mode: 'tdm', teamSize: 0, bots: false, scoreLimit: 30, difficulty: 'normal', isPublic: true, ranked: false });
    expect(sanitizeSettings({ mode: 'dom', teamSize: 2, bots: true, scoreLimit: 10, difficulty: 'hard', isPublic: false }, 8, 30)).toEqual({ mode: 'dom', teamSize: 2, bots: true, scoreLimit: 10, difficulty: 'hard', isPublic: false, ranked: false });
    expect(sanitizeSettings({ teamSize: 99, bots: true, scoreLimit: 7, difficulty: 'god' }, 8, 30)).toEqual({ mode: 'tdm', teamSize: 0, bots: false, scoreLimit: 30, difficulty: 'normal', isPublic: true, ranked: false });
    expect(sanitizeSettings({ teamSize: 4 }, 6, 30).teamSize).toBe(0); // can't exceed the per-room cap
    expect(sanitizeSettings('x', 8, 30).teamSize).toBe(0);
  });
});
