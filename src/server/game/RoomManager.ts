import { Room } from './Room';

export class RoomManager {
  readonly rooms = new Map<string, Room>();
  constructor(private readonly maxRooms: number) {}

  /** Existing room, or a new one (null when the server is at its room cap). */
  getOrCreate(name: string): Room | null {
    let room = this.rooms.get(name);
    if (!room) {
      if (this.rooms.size >= this.maxRooms) return null;
      room = new Room(name);
      this.rooms.set(name, room);
    }
    return room;
  }

  removeIfEmpty(room: Room): void {
    if (room.players.size === 0) this.rooms.delete(room.name);
  }
}
