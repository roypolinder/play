import type { RoomInfo } from '@shared/api';

/** Ask the server about a room before joining (map, rotation, player count). Returns null if unreachable. */
export async function fetchRoomInfo(room: string, signal?: AbortSignal): Promise<RoomInfo | null> {
  try {
    const res = await fetch(`/api/room/${encodeURIComponent(room)}`, { signal, cache: 'no-store' });
    return res.ok ? ((await res.json()) as RoomInfo) : null;
  } catch {
    return null;
  }
}
