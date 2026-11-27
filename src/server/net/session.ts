import type { ServerMsg } from '@shared/protocol';
import type { Player } from '../game/Player';

/** A connected client. Game code only depends on this interface, never on `ws` directly. */
export interface Session {
  readonly ip: string;
  player: Player | null;
  send(msg: ServerMsg | string): void;
  close(): void;
}
