import type { ServerMsg } from '@shared/protocol';
import type { Player } from '../game/Player';

/** A connected client. Game code only depends on this interface, never on `ws` directly. */
export interface Session {
  readonly ip: string;
  player: Player | null;
  send(msg: ServerMsg | string): void;
  /** For stale-able data (snapshots): dropped if the connection is already backed up, so lag never queues up. */
  sendLossy(msg: string): void;
  close(): void;
}
