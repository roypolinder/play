import type { Session } from '../../net/session';
import type { Player } from '../Player';

/** A "connection" that goes nowhere: lets a bot be a normal Player without special cases in the game systems. */
export class BotSession implements Session {
  readonly ip = 'bot';
  player: Player | null = null;
  send(): void { /* bots receive nothing */ }
  sendLossy(): void { /* nothing */ }
  close(): void { /* nothing */ }
}
