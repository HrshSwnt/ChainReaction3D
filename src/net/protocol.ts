import { BOARD_SIZES, GAME_MODES, SERIES_LENGTHS, TURN_LENGTHS } from '../app/settings';
import type { GameMode } from '../app/settings';
import { DIFFICULTIES } from '../game/difficulty';
import type { Difficulty } from '../game/difficulty';
import { EMOTE_IDS } from '../game/emotes';
import type { Emote } from '../game/emotes';
import { MAX_PLAYERS, MIN_PLAYERS, createGame, isPartyAction, playAction } from '../game/engine';
import { MAX_NAME_LENGTH } from '../game/names';
import type { Feats } from '../game/awards';
import { SCORINGS } from '../game/score';
import type { Score, Scoring, Tally } from '../game/score';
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
import { MAX_SCORES } from './scoreKeeper';
import type { KeptScore } from './scoreKeeper';
import { SURPRISES } from './surprise';
import type { Setup, Surprise } from './surprise';

/** Increase when a change would stop older pages from playing with newer ones. */
export const PROTOCOL_VERSION = 16;

/** An online game resumes by itself after this long, so nobody can hold it up forever. */
export const MAX_PAUSE_MS = 120_000;
export const PAUSES_PER_PLAYER = 3;

/** Between the games of a series. */
export const BREAK_MS = 10_000;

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

/** What the host chooses for the next game, or the next series. */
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
  /** One of `SERIES_LENGTHS`. */
  gameCount: number;
  /** Only matters in a series. The first game is always what the host chose. */
  surprise: Surprise;
  scoring: Scoring;
}

/** Several games back to back, for one of `SERIES_LENGTHS` above 1. */
export interface Series {
  length: number;
  /** How many of the games are finished. */
  played: number;
}

/** The time between two games of a series. */
export interface Break {
  /** How long until the next game, or null while the host is holding it. */
  msLeft: number | null;
  /** Indices in `players` of those who do not want to wait. */
  ready: number[];
}

export interface LobbyScore extends Score {
  /** Index among `players` and then `aiNames`, or null if they are not here any more. */
  seat: number | null;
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
  /** Everyone here, and those who left with points. */
  scores: LobbyScore[];
  /** The one being played, or the last one if that was the latest thing to happen. */
  series: Series | null;
  /** Null unless a series is about to go on. */
  break: Break | null;
}

export interface Member {
  name: string;
  /** A secret that proves who someone is when they come back. */
  token: string;
}

/** What the next host needs, besides what every guest knows, to take over the room. */
export interface Succession {
  /** Everyone with a place in the room, in order of joining but with the host first. */
  members: (Member & { hasLeft: boolean })[];
  /**
   * Index in `members` of the person in each seat. Null if no game is running, or if whoever
   * receives this is not in it, and so could not carry it on.
   */
  seats: number[] | null;
  /** By seat. */
  pausesUsed: number[];
  lastGameId: number;
  scores: KeptScore[];
  series: Series | null;
  /** What the games of the series were played on so far. */
  past: Setup[];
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
  /** The seat of whoever has the first turn. */
  first: number;
  you: number;
  names: string[];
  actions: WireAction[];
  away: number[];
  /** How much of the current turn is left. Means nothing if turns are not timed. */
  turnMsLeft: number;
}

export type RejectReason = 'full' | 'version' | 'replaced';

export type GuestMessage =
  /** `token` is a secret that lets the same guest reclaim their seat. */
  | { type: 'hello'; version: number; name: string; token: string }
  | { type: 'action'; gameId: number; sync: number; index: number; action: WireAction }
  | { type: 'pause'; gameId: number; paused: boolean }
  | { type: 'emote'; gameId: number; emote: Emote }
  /** Done with the result of the last game. */
  | { type: 'ready' }
  | { type: 'leave' };

export type HostMessage =
  | { type: 'lobby'; lobby: Lobby }
  | { type: 'game'; game: GameSnapshot }
  | { type: 'action'; gameId: number; index: number; action: WireAction }
  | { type: 'away'; players: number[] }
  | ({ type: 'pause'; gameId: number } & PauseStatus)
  | { type: 'emote'; gameId: number; player: number; emote: Emote }
  | { type: 'rejected'; reason: RejectReason }
  | { type: 'scoreCleared' }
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
  gameCount,
  surprise,
  scoring,
}: RoomOptions): RoomOptions {
  const party = { hidePowerUps, zones, hasSpecialCells };
  const board = { boardSize, boardShape };
  const timer = { turnSeconds, timeUp };
  const series = { gameCount, surprise, scoring };
  return { mode, ...party, ...board, aiCount, difficulty, ...timer, ...series };
}

/** Trims a name to what the game allows, or returns `fallback` if nothing is left. */
export function cleanName(name: string, fallback: string): string {
  return name.trim().slice(0, MAX_NAME_LENGTH).trim() || fallback;
}

/** What a game starts with. */
type Opening = Pick<
  GameSnapshot,
  | 'names'
  | 'aiCount'
  | 'boardSize'
  | 'boardShape'
  | 'seed'
  | 'zones'
  | 'hasSpecialCells'
  | 'first'
>;

/** The game of a snapshot before anything happened. */
export function openGame(opening: Opening): GameState {
  const { names, aiCount, boardSize, boardShape, seed, zones, hasSpecialCells, first } = opening;
  const party = seed === null ? null : { seed, zones, hasSpecialCells };
  return createGame(names.length, aiCount, boardSize, names, boardShape, party, first);
}

/** Rebuilds a game from a snapshot. Returns null if it breaks the rules. */
export function restoreGame(
  snapshot: Opening & Pick<GameSnapshot, 'actions'>,
): GameState | null {
  let state = openGame(snapshot);
  for (const action of snapshot.actions) {
    const result = playAction(state, fromWire(action, snapshot.boardSize));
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
    case 'ready':
      return { type: 'ready' };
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
      const reason = (['full', 'version', 'replaced'] as const).find(
        (known) => known === data.reason,
      );
      return reason ? { type: 'rejected', reason } : null;
    }
    case 'scoreCleared':
      return { type: 'scoreCleared' };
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
  const { aiCount, difficulty, turnSeconds, timeUp, gameCount, surprise, scoring } = data;
  if (!isOneOf(GAME_MODES, mode)) return null;
  if (typeof hidePowerUps !== 'boolean' || typeof hasSpecialCells !== 'boolean') return null;
  if (!isOneOf(ZONE_CHOICES, zones)) return null;
  if (!isOneOf(BOARD_SIZES, boardSize) || !isOneOf(BOARD_SHAPES, boardShape)) return null;
  if (!isCount(aiCount) || !isOneOf(DIFFICULTIES, difficulty)) return null;
  if (!isOneOf(TURN_LENGTHS, turnSeconds) || !isOneOf(TIME_UP_RULES, timeUp)) return null;
  if (!isOneOf(SERIES_LENGTHS, gameCount) || !isOneOf(SCORINGS, scoring)) return null;
  if (!isOneOf(SURPRISES, surprise)) return null;
  const party = { hidePowerUps, zones, hasSpecialCells };
  const board = { boardSize, boardShape };
  const timer = { turnSeconds, timeUp };
  const series = { gameCount, surprise, scoring };
  return { mode, ...party, ...board, aiCount, difficulty, ...timer, ...series };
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
  const series = parseSeries(data.series);
  const nextBreak = parseBreak(data.break, players.length);
  const scores = parseList(data.scores, (score) =>
    parseLobbyScore(score, players.length + aiNames.length),
  );
  if (series === undefined || nextBreak === undefined || !scores) return null;
  return { ...options, players, you, inGame, coHost, aiNames, scores, series, break: nextBreak };
}

/** Returns undefined if it is not valid, because null means that there is no series. */
function parseSeries(data: unknown): Series | null | undefined {
  if (data === null) return null;
  if (!isRecord(data)) return undefined;
  const { length, played } = data;
  if (!isOneOf(SERIES_LENGTHS, length) || !isCount(played) || played > length) return undefined;
  return { length, played };
}

/** Returns undefined if it is not valid, because null means that there is no break. */
function parseBreak(data: unknown, playerCount: number): Break | null | undefined {
  if (data === null) return null;
  if (!isRecord(data)) return undefined;
  const { msLeft, ready } = data;
  if (msLeft !== null && !(isCount(msLeft) && msLeft <= BREAK_MS)) return undefined;
  if (!isSeatList(ready) || !ready.every((i) => i < playerCount)) return undefined;
  return { msLeft, ready };
}

function parseLobbyScore(data: unknown, seatCount: number): LobbyScore | null {
  const score = parseScore(data);
  if (!score) return null;
  const { seat } = data as { seat: unknown };
  return seat === null || (isCount(seat) && seat < seatCount) ? { ...score, seat } : null;
}

function parseKeptScore(data: unknown): KeptScore | null {
  const score = parseScore(data);
  if (!score) return null;
  const { owner, lastStart } = data as { owner: unknown; lastStart: unknown };
  if (!isCount(lastStart)) return null;
  if (score.isAI) return isCount(owner) ? { ...score, owner, lastStart } : null;
  return isToken(owner) ? { ...score, owner, lastStart } : null;
}

function parseScore(data: unknown): Score | null {
  if (!isRecord(data)) return null;
  const { name, isAI, trophies } = data;
  const [series, room] = [parseTally(data.series), parseTally(data.room)];
  const game = data.game === null ? null : parseTally(data.game);
  if (!isString(name, MAX_NAME_LENGTH) || typeof isAI !== 'boolean') return null;
  const feats = parseFeats(data.feats);
  if (!series || !room || (data.game !== null && !game) || !isCount(trophies)) return null;
  return feats && { name, isAI, game, series, room, trophies, feats };
}

function parseTally(data: unknown): Tally | null {
  if (!isRecord(data) || !isCount(data.points) || !isCount(data.wins)) return null;
  return { points: data.points, wins: data.wins };
}

function parseFeats(data: unknown): Feats | null {
  if (!isRecord(data)) return null;
  const { chain, captures, comeback } = data;
  if (!isCount(chain) || !isCount(captures)) return null;
  if (comeback !== null && !(isCount(comeback) && comeback < 100)) return null;
  return { chain, captures, comeback };
}

/** Returns null if any of the items is not valid. */
function parseList<T>(data: unknown, parse: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(data) || data.length > MAX_SCORES) return null;
  const items = data.map(parse);
  return items.includes(null) ? null : (items as T[]);
}

function parseSetup(data: unknown): Setup | null {
  if (!isRecord(data)) return null;
  const { mode, boardSize, boardShape } = data;
  if (!isOneOf(GAME_MODES, mode)) return null;
  if (!isOneOf(BOARD_SIZES, boardSize) || !isOneOf(BOARD_SHAPES, boardShape)) return null;
  return { mode, boardSize, boardShape };
}

function parseSuccession(data: unknown): Succession | null {
  if (!isRecord(data)) return null;
  const { members, seats, pausesUsed, lastGameId } = data;
  const isMember = (value: unknown): value is Succession['members'][number] =>
    isRecord(value) &&
    isString(value.name, MAX_NAME_LENGTH) &&
    isToken(value.token) &&
    typeof value.hasLeft === 'boolean';
  if (!Array.isArray(members) || members.length > MAX_PLAYERS) return null;
  if (!members.every(isMember) || !isCount(lastGameId)) return null;
  if (!Array.isArray(pausesUsed) || !pausesUsed.every(isCount)) return null;
  const scores = parseList(data.scores, parseKeptScore);
  const series = parseSeries(data.series);
  const past = parseList(data.past, parseSetup);
  if (!scores || series === undefined || !past) return null;
  if (seats !== null && !(isSeatList(seats) && seats.every((i) => i < members.length))) return null;
  return {
    members: members.map(({ name, token, hasLeft }) => ({ name, token, hasLeft })),
    seats,
    pausesUsed,
    lastGameId,
    scores,
    series,
    past,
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
  const { gameId, sync, seed, first, you, names, actions, away, turnMsLeft } = data;
  const options = parseOptions(data);
  const pause = parsePauseStatus(data);
  if (!options || !pause || !isCount(gameId) || !isCount(sync) || !isCount(you)) return null;
  if (options.mode === 'party' ? !(isCount(seed) && seed < SEEDS) : seed !== null) return null;
  if (!isNameList(names) || names.length < MIN_PLAYERS) return null;
  if (!isCount(first) || first >= names.length) return null;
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
    first,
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
