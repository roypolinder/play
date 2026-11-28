/** Bot lifecycle: keep teams filled to `teamSize` with bots when the room allows it, and run their AI. */
import { BOT_NAMES, BOT_SKILL } from '@shared/lobby';
import { DEFAULT_CLASSES, cloneLoadout } from '@shared/loadout';
import type { Room } from '../Room';
import { Player } from '../Player';
import { BotSession } from '../bots/BotSession';
import { newBrain, thinkBot, type BotBrain } from '../bots/ai';
import { spawnPlayer } from './match';

export const brains = new WeakMap<Player, BotBrain>();
export const humans = (room: Room): Player[] => [...room.players.values()].filter((p) => !p.isBot);
export const botsIn = (room: Room): Player[] => [...room.players.values()].filter((p) => p.isBot);

function addBot(room: Room, team: 0 | 1): void {
  const used = new Set([...room.players.values()].map((p) => p.name));
  const name = BOT_NAMES.find((n) => !used.has(`[BOT] ${n}`)) ?? `Bot${room.nextId}`;
  const cls = cloneLoadout(DEFAULT_CLASSES[Math.floor(Math.random() * DEFAULT_CLASSES.length)]!);
  cls.streaks = [];
  const session = new BotSession();
  const bot = new Player(room.nextId++, session, room, `[BOT] ${name}`, team, cls);
  bot.isBot = true;
  session.player = bot;
  const [lo, hi] = BOT_SKILL[room.settings.difficulty];
  brains.set(bot, newBrain(lo + Math.random() * (hi - lo)));
  room.players.set(bot.id, bot);
  spawnPlayer(room, bot);
}

/** Add or remove bots so each team has `teamSize` players (humans first). Returns true if anything changed. */
export function balanceBots(room: Room): boolean {
  if (!room.settings.bots) return removeAllBots(room);
  if (humans(room).length === 0) return removeAllBots(room);
  let changed = false;
  for (const team of [0, 1] as const) {
    const members = [...room.players.values()].filter((p) => p.team === team);
    let over = members.length - room.settings.teamSize;
    for (const b of members.filter((p) => p.isBot)) { if (over-- <= 0) break; removeBot(room, b); changed = true; }
    for (let n = members.length; n < room.settings.teamSize; n++) { addBot(room, team); changed = true; }
  }
  return changed;
}

function removeBot(room: Room, bot: Player): void {
  room.players.delete(bot.id);
}

function removeAllBots(room: Room): boolean {
  const bots = botsIn(room);
  for (const b of bots) removeBot(room, b);
  return bots.length > 0;
}

/** Make room for a human on `team` by dropping a bot (called before they join). Returns false if the room is truly full of humans. */
export function freeSlotFor(room: Room): boolean {
  if (room.players.size < room.capacity) return true;
  const bot = botsIn(room)[0];
  if (!bot) return false;
  removeBot(room, bot);
  return true;
}

export function tickBots(room: Room, now: number): void {
  for (const b of room.players.values()) {
    if (!b.isBot) continue;
    const brain = brains.get(b);
    if (brain) thinkBot(room, b, brain, now);
  }
}
