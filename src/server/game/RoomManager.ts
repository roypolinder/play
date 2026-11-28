import { MAP_IDS, isMapId, type MapChoice, type MapId } from '@shared/maps';
import type { RoomSettings } from '@shared/lobby';
import type { AccountStore } from '../accounts/store';
import type { AntiCheat } from '../anticheat/AntiCheat';
import { Room } from './Room';

export class RoomManager {
  readonly rooms = new Map<string, Room>();
  constructor(private readonly maxRooms: number, private readonly maxPlayers: number, private readonly accounts: AccountStore | null = null, private readonly ac: AntiCheat | null = null) {}

  /** Existing room, or a new one (null when the server is at its room cap). */
  getOrCreate(name: string, settings: RoomSettings, choice: MapChoice = 'rotate'): Room | null {
    let room = this.rooms.get(name);
    if (!room) {
      if (this.rooms.size >= this.maxRooms) return null;
      const rotation: MapId[] = isMapId(choice) ? [choice] : [...MAP_IDS].sort(() => Math.random() - 0.5);
      room = new Room(name, rotation, settings, this.maxPlayers);
      room.accounts = this.accounts;
      room.ac = this.ac;
      this.rooms.set(name, room);
    }
    return room;
  }

  removeIfEmpty(room: Room): void {
    if (room.players.size === 0) this.rooms.delete(room.name);
  }
}
