import { BOARD_SIZES, GAME_MODES, TURN_LENGTHS } from '../app/settings';
import type { GameMode } from '../app/settings';
import { DIFFICULTIES } from '../game/difficulty';
import type { Difficulty } from '../game/difficulty';
import { EMOTE_IDS } from '../game/emotes';
import type { Emote } from '../game/emotes';
import { MAX_PLAYERS, MIN_PLAYERS, createGame, isPartyAction, playAction } from '../game/engine';
import { MAX_NAME_LENGTH } from '../game/names';
import { BOARD_SHAPES } from '../game/shapes';
import type { BoardShape } from '../game/shapes';
import { TIME_UP_RULES } from '../game/timeUp';
import type { TimeUpRule } from '../game/timeUp';
import { POWER_UPS, ZONE_CHOICES } from '../game/types';
import type {
  Action,
  GameState,
  PartyAction,
  Position,
  PowerUp,
  PowerUpUse,
  ZoneChoice,
} from '../game/types';

/** Increase when a change would stop older pages from playing with newer ones. */
export const PROTOCOL_VERSION = 14;

/** An online game resumes by itself after this long, so nobody can hold it up forever. */
export const MAX_PAUSE_MS = 120_000;
export const PAUSES_PER_PLAYER = 3;

/** How many different games luck can lead to. */
export const SEEDS = 2 ** 32;

/** Power-ups that are aimed at a cell. */
type CellUse = Extract<PowerUpUse, { at: Position }>['use'];

/** An action as sent, which can be compared with ===. Cells are numbered y * boardSize + x. */
export type WireAction =
  | number
  | Extract<Action, string>
  | `pick:${PowerUp}`
  | `${CellUse}:${number}`
  /** Followed by the player who is held back. */
  | `grounded:${number}`
  | 'scatter';

/** What the host chooses for the next game. */
export interface RoomOptions {
  mode: GameMode;
  hidePowerUps: boolean;
  zones: ZoneChoice;
  hasSpecialCells: boolean;
  boardSize: number;
  boardShape: BoardShape;
  aiCount: number;
  difficulty: Difficulty;
  turnSeconds: number;
  timeUp: TimeUpRule;
}

export interface Lobby extends RoomOptions {
  /** People in the room, host first. */
  players: string[];
  /** Index in `players` of whoever receives this. */
  you: number;
  /** Whether a game is under way. */
  inGame: boolean;
  /** Index in `players` of whoever the host chose to take over, if anyone. */
  coHost: number | null;
  /** As many as `aiCount`. Nobody in the room has one of these names. */
  aiNames: string[];
}

export interface Member {
  name: string;
  /** A secret that proves who someone is when they come back. */
  token: string;
}

/** What the next host needs, besides what every guest knows, to take over the room. */
export interface Succession {
  /** Everyone with a place in the room, in order of joining but with the host first. */
  members: Member[];
  /** Index in `members` of the person in each seat, or null if no game is running. */
  seats: number[] | null;
  /** By seat. */
  pausesUsed: number[];
  lastGameId: number;
}

export interface PauseStatus {
  /** The seat of whoever paused, or null while the game is running. */
  pausedBy: number | null;
  /** How long until it resumes by itself. */
  pauseMsLeft: number;
  /** How many more times whoever receives this may pause. */
  pausesLeft: number;
}

/** A whole game so far. Actions are deterministic, so replaying them gives the board. */
export interface GameSnapshot extends RoomOptions, PauseStatus {
  /** Tells apart messages from different games in the same room. */
  gameId: number;
  /**
   * Counts the snapshots sent to this guest. Their actions repeat it, so that the host can
   * tell which were sent before they got the latest one.
   */
  sync: number;
  /** Where the luck comes from in a Party game. Null in Classic. */
  seed: number | null;
  you: number;
  names: string[];
  actions: WireAction[];
  away: number[];
  /** How much of the current turn is left. Means nothing if turns are not timed. */
  turnMsLeft: number;
}

export type RejectReason = 'full' | 'started' | 'version' | 'replaced';

export type GuestMessage =
  /** `token` is a secret that lets the same guest reclaim their seat. */
  | { type: 'hello'; version: number; name: string; token: string }
  | { type: 'action'; gameId: number; sync: number; index: number; action: WireAction }
  | { type: 'pause'; gameId: number; paused: boolean }
  | { type: 'emote'; gameId: number; emote: Emote }
  | { type: 'leave' };

export type HostMessage =
  | { type: 'lobby'; lobby: Lobby }
  | { type: 'game'; game: GameSnapshot }
  | { type: 'action'; gameId: number; index: number; action: WireAction }
  | { type: 'away'; players: number[] }
  | ({ type: 'pause'; gameId: number } & PauseStatus)
  | { type: 'emote'; gameId: number; player: number; emote: Emote }
  | { type: 'rejected'; reason: RejectReason }
  /** Sent only to whoever is next in line to be the host, or null if that changed. */
  | { type: 'succession'; succession: Succession | null }
  /** The host is stepping down, and may be leaving altogether. */
  | { type: 'handOff'; isLeaving: boolean };

export function toWire(action: Action, boardSize: number): WireAction {
  const toNumber = ({ x, y }: Position) => y * boardSize + x;
  if (typeof action === 'string') return action;
  if (!isPartyAction(action)) return toNumber(action);
  if ('pick' in action) return `pick:${action.pick}`;
  if (action.use === 'scatter') return action.use;
  if (action.use === 'grounded') return `${action.use}:${action.playerId}`;
  return `${action.use}:${toNumber(action.at)}`;
}

export function fromWire(action: WireAction, boardSize: number): Action {
  const toPosition = (cell: number) => ({ x: cell % boardSize, y: Math.floor(cell / boardSize) });
  if (typeof action === 'number') return toPosition(action);
  if (action === 'skip' || action === 'handOver') return action;
  return partyActionFromWire(action, toPosition);
}

function partyActionFromWire(
  action: Exclude<WireAction, number | 'skip' | 'handOver'>,
  toPosition: (cell: number) => Position,
): PartyAction {
  const [name, target] = action.split(':');
  if (name === 'pick') return { pick: target as PowerUp };
  const use = name as PowerUp;
  if (use === 'scatter') return { use };
  if (use === 'grounded') return { use, playerId: Number(target) };
  return { use, at: toPosition(Number(target)) };
}

/** Takes the options out of something that has more in it. */
export function pickOptions({
  mode,
  hidePowerUps,
  zones,
  hasSpecialCells,
  boardSize,
  boardShape,
  aiCount,
  difficulty,
  turnSeconds,
  timeUp,
}: RoomOptions): RoomOptions {
  const party = { hidePowerUps, zones, hasSpecialCells };
  const board = { boardSize, boardShape };
  return { mode, ...party, ...board, aiCount, difficulty, turnSeconds, timeUp };
}

/** Trims a name to what the game allows, or returns `fallback` if nothing is left. */
export function cleanName(name: string, fallback: string): string {
  return name.trim().slice(0, MAX_NAME_LENGTH).trim() || fallback;
}

/** Rebuilds a game from a snapshot. Returns null if it breaks the rules. */
export function restoreGame({
  names,
  aiCount,
  boardSize,
  boardShape,
  seed,
  zones,
  hasSpecialCells,
  actions,
}: Pick<
  GameSnapshot,
  | 'names'
  | 'aiCount'
  | 'boardSize'
  | 'boardShape'
  | 'seed'
  | 'zones'
  | 'hasSpecialCells'
  | 'actions'
>): GameState | null {
  const party = seed === null ? null : { seed, zones, hasSpecialCells };
  let state = createGame(names.length, aiCount, boardSize, names, boardShape, party);
  for (const action of actions) {
    const result = playAction(state, fromWire(action, boardSize));
    if (!result) return null;
    state = result.state;
  }
  return state;
}

// Messages come from other people's browsers, so their contents are checked
// before use. Anything unexpected is ignored by returning null.

export function parseGuestMessage(data: unknown): GuestMessage | null {
  if (!isRecord(data)) return null;
  switch (data.type) {
    case 'hello': {
      const { version, name, token } = data;
      const isValid = isCount(version) && isString(name, 100) && isToken(token);
      return isValid ? { type: 'hello', version, name, token } : null;
    }
    case 'action': {
      const message = parseAction(data);
      return message && isCount(data.sync) ? { ...message, sync: data.sync } : null;
    }
    case 'pause': {
      const { gameId, paused } = data;
      const isValid = isCount(gameId) && typeof paused === 'boolean';
      return isValid ? { type: 'pause', gameId, paused } : null;
    }
    case 'emote': {
      const { gameId, emote } = data;
      const isValid = isCount(gameId) && isOneOf(EMOTE_IDS, emote);
      return isValid ? { type: 'emote', gameId, emote } : null;
    }
    case 'leave':
      return { type: 'leave' };
    default:
      return null;
  }
}

export function parseHostMessage(data: unknown): HostMessage | null {
  if (!isRecord(data)) return null;
  switch (data.type) {
    case 'lobby': {
      const lobby = parseLobby(data.lobby);
      return lobby && { type: 'lobby', lobby };
    }
    case 'game': {
      const game = parseSnapshot(data.game);
      return game && { type: 'game', game };
    }
    case 'action':
      return parseAction(data);
    case 'away':
      return isSeatList(data.players) ? { type: 'away', players: data.players } : null;
    case 'pause': {
      const status = parsePauseStatus(data);
      return status && isCount(data.gameId)
        ? { type: 'pause', gameId: data.gameId, ...status }
        : null;
    }
    case 'emote': {
      const { gameId, player, emote } = data;
      const isValid = isCount(gameId) && isCount(player) && isOneOf(EMOTE_IDS, emote);
      return isValid ? { type: 'emote', gameId, player, emote } : null;
    }
    case 'rejected': {
      const reason = (['full', 'started', 'version', 'replaced'] as const).find(
        (known) => known === data.reason,
      );
      return reason ? { type: 'rejected', reason } : null;
    }
    case 'succession': {
      if (data.succession === null) return { type: 'succession', succession: null };
      const succession = parseSuccession(data.succession);
      return succession && { type: 'succession', succession };
    }
    case 'handOff':
      return typeof data.isLeaving === 'boolean'
        ? { type: 'handOff', isLeaving: data.isLeaving }
        : null;
    default:
      return null;
  }
}

function parseAction(data: Record<string, unknown>) {
  const { gameId, index, action } = data;
  if (!isCount(gameId) || !isCount(index) || !isWireAction(action)) return null;
  return { type: 'action' as const, gameId, index, action };
}

function parseOptions(data: Record<string, unknown>): RoomOptions | null {
  const { mode, hidePowerUps, zones, hasSpecialCells, boardSize, boardShape } = data;
  const { aiCount, difficulty, turnSeconds, timeUp } = data;
  if (!isOneOf(GAME_MODES, mode)) return null;
  if (typeof hidePowerUps !== 'boolean' || typeof hasSpecialCells !== 'boolean') return null;
  if (!isOneOf(ZONE_CHOICES, zones)) return null;
  if (!isOneOf(BOARD_SIZES, boardSize) || !isOneOf(BOARD_SHAPES, boardShape)) return null;
  if (!isCount(aiCount) || !isOneOf(DIFFICULTIES, difficulty)) return null;
  if (!isOneOf(TURN_LENGTHS, turnSeconds) || !isOneOf(TIME_UP_RULES, timeUp)) return null;
  const party = { hidePowerUps, zones, hasSpecialCells };
  const board = { boardSize, boardShape };
  return { mode, ...party, ...board, aiCount, difficulty, turnSeconds, timeUp };
}

function parseLobby(data: unknown): Lobby | null {
  if (!isRecord(data)) return null;
  const { players, you, inGame, coHost, aiNames } = data;
  const options = parseOptions(data);
  if (!options || typeof inGame !== 'boolean') return null;
  if (!isNameList(aiNames) || aiNames.length !== options.aiCount) return null;
  if (!isNameList(players) || !players.length || !isCount(you) || you >= players.length) return null;
  if (players.length + options.aiCount > MAX_PLAYERS) return null;
  if (coHost !== null && !(isCount(coHost) && coHost < players.length)) return null;
  return { ...options, players, you, inGame, coHost, aiNames };
}

function parseSuccession(data: unknown): Succession | null {
  if (!isRecord(data)) return null;
  const { members, seats, pausesUsed, lastGameId } = data;
  const isMember = (value: unknown): value is Member =>
    isRecord(value) && isString(value.name, MAX_NAME_LENGTH) && isToken(value.token);
  if (!Array.isArray(members) || members.length > MAX_PLAYERS) return null;
  if (!members.every(isMember) || !isCount(lastGameId)) return null;
  if (!Array.isArray(pausesUsed) || !pausesUsed.every(isCount)) return null;
  if (seats !== null && !(isSeatList(seats) && seats.every((i) => i < members.length))) return null;
  return {
    members: members.map(({ name, token }) => ({ name, token })),
    seats,
    pausesUsed,
    lastGameId,
  };
}

function parsePauseStatus(data: Record<string, unknown>): PauseStatus | null {
  const { pausedBy, pauseMsLeft, pausesLeft } = data;
  if (pausedBy !== null && !(isCount(pausedBy) && pausedBy < MAX_PLAYERS)) return null;
  if (!isCount(pauseMsLeft) || pauseMsLeft > MAX_PAUSE_MS || !isCount(pausesLeft)) return null;
  return { pausedBy, pauseMsLeft, pausesLeft };
}

function parseSnapshot(data: unknown): GameSnapshot | null {
  if (!isRecord(data)) return null;
  const { gameId, sync, seed, you, names, actions, away, turnMsLeft } = data;
  const options = parseOptions(data);
  const pause = parsePauseStatus(data);
  if (!options || !pause || !isCount(gameId) || !isCount(sync) || !isCount(you)) return null;
  if (options.mode === 'party' ? !(isCount(seed) && seed < SEEDS) : seed !== null) return null;
  if (!isNameList(names) || names.length < MIN_PLAYERS) return null;
  if (pause.pausedBy !== null && pause.pausedBy >= names.length) return null;
  if (you >= names.length - options.aiCount || !isSeatList(away)) return null;
  if (!Array.isArray(actions) || !actions.every(isWireAction)) return null;
  if (!isCount(turnMsLeft) || turnMsLeft > options.turnSeconds * 1000) return null;
  return {
    ...options,
    ...pause,
    gameId,
    sync,
    seed: seed as number | null,
    you,
    names,
    actions,
    away,
    turnMsLeft,
  };
}

function isRecord(data: unknown): data is Record<string, unknown> {
  return typeof data === 'object' && data !== null;
}

function isCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

function isString(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.length <= maxLength;
}

function isToken(value: unknown): value is string {
  return isString(value, 100) && value !== '';
}

function isOneOf<T>(known: readonly T[], value: unknown): value is T {
  return known.includes(value as T);
}

function isWireAction(value: unknown): value is WireAction {
  if (typeof value !== 'string') return isCount(value);
  if (value === 'skip' || value === 'handOver' || value === 'scatter') return true;
  const [, name, target] = /^([a-z]+):([a-z]+|\d{1,3})$/.exec(value) ?? [];
  if (name === 'pick') return isOneOf(POWER_UPS, target);
  return isOneOf(POWER_UPS, name) && name !== 'scatter' && /^\d/.test(target);
}

function isNameList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_PLAYERS &&
    value.every((name) => isString(name, MAX_NAME_LENGTH))
  );
}

function isSeatList(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_PLAYERS &&
    value.every((seat) => isCount(seat) && seat < MAX_PLAYERS)
  );
}
