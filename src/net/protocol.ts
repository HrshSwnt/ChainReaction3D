import { playAction } from '../engines/current';
import {
  BOARD_SIZES,
  GAME_MODES,
  HINTS_FOR,
  HINT_LIMITS,
  SERIES_LENGTHS,
  TURN_LENGTHS,
  pickPartyRules,
} from '../app/settings';
import type { GameOptions } from '../app/settings';
import { DIFFICULTIES } from '../game/difficulty';
import { EMOTE_IDS } from '../game/emotes';
import type { Emote } from '../game/emotes';
import { MAX_PLAYERS, MIN_PLAYERS, createGame, isPartyAction } from '../game/engine';
import { MAX_NAME_LENGTH } from '../game/names';
import { getRoom } from '../game/party';
import type { Feats } from '../game/awards';
import { SCORINGS } from '../game/score';
import type { Score, Tally } from '../game/score';
import { BOARD_SHAPES } from '../game/shapes';
import { TIME_UP_RULES } from '../game/timeUp';
import { POWER_UPS, STACK_SIZES, USE_LIMITS, ZONE_CHOICES, isAimedAtPlayer } from '../game/types';
import type {
  Action,
  GameState,
  PartyAction,
  PlayerPowerUp,
  Position,
  PowerUp,
  PowerUpUse,
} from '../game/types';
import { BREAK_MS } from '../match/contest';
import { isOrder } from '../match/order';
import type { Break, Match, SavedContest, SeatScore, Series } from '../match/contest';
import { MAX_SCORES } from '../match/scoreKeeper';
import type { KeptScore, Owner } from '../match/scoreKeeper';
import { SURPRISES } from '../match/surprise';
import type { Setup } from '../match/surprise';
import { CHOICE_COUNT, VOTE_MS } from '../match/vote';
import type { Choice, Vote } from '../match/vote';

/** Increase when a change would stop older pages from playing with newer ones. */
export const PROTOCOL_VERSION = 21;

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
  | `${PlayerPowerUp}:${number}`
  | 'scatter';

export interface Lobby extends Match {
  /** People in the room, host first. */
  players: string[];
  /** The seat of whoever receives this. */
  you: number;
  /** Index in `players` of whoever the host chose to take over, if anyone. */
  coHost: number | null;
  /** As many as `aiCount`. Nobody in the room has one of these names. */
  aiNames: string[];
  /** Who has each seat: an index in `players` and then `aiNames`, as if they were one list. */
  order: number[];
  /** Whether everyone votes before the next game. The host can decide against it each time. */
  startsVote: boolean;
}

export interface Member {
  name: string;
  /** A secret that proves who someone is when they come back. */
  token: string;
}

/** What the next host needs, besides what every guest knows, to take over the room. */
export interface Succession extends SavedContest {
  /** Everyone with a place in the room, in order of joining but with the host first. */
  members: (Member & { hasLeft: boolean })[];
  /** The order of turns that the host chose, which may lack some people. Empty if it was not changed. */
  order: Owner[];
  /**
   * Who has each seat. Null if no game is running, or if whoever receives this is not in it, and
   * so could not carry it on.
   */
  seats: Owner[] | null;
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
export interface GameSnapshot extends GameOptions, PauseStatus {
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
  /** The seats that get hints, or null if all do. The score decides this when the game starts. */
  hintSeats: number[] | null;
  /** The seats of those who get help in a Party game for being last in the series. */
  trailing: number[];
  you: number;
  names: string[];
  /** As many as `aiCount`. */
  aiSeats: number[];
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
  /** For one of the choices, by index. */
  | { type: 'vote'; voteId: number; choice: number }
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
  if ('playerId' in action) return `${action.use}:${action.playerId}`;
  return `${action.use}:${toNumber(action.at)}`;
}

export function fromWire(action: WireAction, boardSize: number): Action {
  const toPosition = (cell: number) => ({ x: cell % boardSize, y: Math.floor(cell / boardSize) });
  if (typeof action === 'number') return toPosition(action);
  if (action === 'skip' || action === 'handOver' || action === 'hint') return action;
  return partyActionFromWire(action, toPosition);
}

function partyActionFromWire(
  action: Exclude<WireAction, number | Extract<Action, string>>,
  toPosition: (cell: number) => Position,
): PartyAction {
  const [name, target] = action.split(':');
  if (name === 'pick') return { pick: target as PowerUp };
  const use = name as PowerUp;
  if (use === 'scatter') return { use };
  if (isAimedAtPlayer(use)) return { use, playerId: Number(target) };
  return { use, at: toPosition(Number(target)) };
}

/** Trims a name to what the game allows, or returns `fallback` if nothing is left. */
export function cleanName(name: string, fallback: string): string {
  return name.trim().slice(0, MAX_NAME_LENGTH).trim() || fallback;
}

/** What a game starts with. */
type Opening = Pick<
  GameSnapshot,
  | 'names'
  | 'aiSeats'
  | 'boardSize'
  | 'boardShape'
  | 'seed'
  | 'hasCrates'
  | 'zones'
  | 'hasSpecialCells'
  | 'stackSize'
  | 'usesPerTurn'
  | 'hasCatchUp'
  | 'trailing'
  | 'first'
>;

/** The game of a snapshot before anything happened. */
export function openGame(opening: Opening): GameState {
  const { names, aiSeats, boardSize, boardShape, seed, trailing, first } = opening;
  const party = seed === null ? null : { ...pickPartyRules(opening), seed, trailing };
  return createGame(names.length, aiSeats, boardSize, names, boardShape, party, first);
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
    case 'vote': {
      const { voteId, choice } = data;
      const isValid = isCount(voteId) && isCount(choice) && choice < CHOICE_COUNT;
      return isValid ? { type: 'vote', voteId, choice } : null;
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

function parseOptions(data: Record<string, unknown>): GameOptions | null {
  const { mode, hidePowerUps, hasCrates, zones, hasSpecialCells } = data;
  const { stackSize, usesPerTurn, hasCatchUp } = data;
  const { boardSize, boardShape } = data;
  const { aiCount, difficulty, turnSeconds, timeUp, hintLimit, hintsFor } = data;
  const { gameCount, surprise, hasVotes, scoring } = data;
  if (!isOneOf(GAME_MODES, mode)) return null;
  if (typeof hidePowerUps !== 'boolean' || typeof hasCrates !== 'boolean') return null;
  if (typeof hasSpecialCells !== 'boolean') return null;
  if (!isOneOf(ZONE_CHOICES, zones) || typeof hasCatchUp !== 'boolean') return null;
  if (!isOneOf(STACK_SIZES, stackSize) || !isOneOf(USE_LIMITS, usesPerTurn)) return null;
  if (usesPerTurn > getRoom({ stackSize })) return null;
  if (!isOneOf(BOARD_SIZES, boardSize) || !isOneOf(BOARD_SHAPES, boardShape)) return null;
  if (!isCount(aiCount) || !isOneOf(DIFFICULTIES, difficulty)) return null;
  if (!isOneOf(TURN_LENGTHS, turnSeconds) || !isOneOf(TIME_UP_RULES, timeUp)) return null;
  if (!isOneOf(HINT_LIMITS, hintLimit) || !isOneOf(HINTS_FOR, hintsFor)) return null;
  if (!isOneOf(SERIES_LENGTHS, gameCount) || !isOneOf(SCORINGS, scoring)) return null;
  if (!isOneOf(SURPRISES, surprise) || typeof hasVotes !== 'boolean') return null;
  const rules = { hasCrates, zones, hasSpecialCells, stackSize, usesPerTurn, hasCatchUp };
  const party = { hidePowerUps, ...rules };
  const board = { boardSize, boardShape };
  const timer = { turnSeconds, timeUp };
  const hints = { hintLimit, hintsFor };
  const series = { gameCount, surprise, hasVotes, scoring };
  return { mode, ...party, ...board, aiCount, difficulty, ...timer, ...hints, ...series };
}

function parseLobby(data: unknown): Lobby | null {
  if (!isRecord(data)) return null;
  const { players, you, first, startsVote, inGame, coHost, aiNames, order } = data;
  const options = parseOptions(data);
  if (!options || typeof inGame !== 'boolean' || typeof startsVote !== 'boolean') return null;
  if (!isNameList(aiNames) || aiNames.length !== options.aiCount) return null;
  if (!isNameList(players) || !players.length) return null;
  const seatCount = players.length + aiNames.length;
  if (seatCount > MAX_PLAYERS) return null;
  if (!isSeatList(order) || !isOrder(order, seatCount)) return null;
  const isPerson = (seat: unknown): seat is number => isCount(seat) && order[seat] < players.length;
  if (!isPerson(you) || !isCount(first) || first >= seatCount) return null;
  if (coHost !== null && !(isCount(coHost) && coHost < players.length)) return null;
  const series = parseSeries(data.series);
  const nextBreak = parseBreak(data.break, isPerson);
  const scores = parseList(data.scores, (score) =>
    parseLobbyScore(score, seatCount),
  );
  const vote = parseVote(data.vote, isPerson);
  if (series === undefined || nextBreak === undefined || !scores || vote === undefined) return null;
  const room = { players, you, first, startsVote, inGame, coHost, aiNames, order };
  return { ...options, ...room, scores, series, break: nextBreak, vote };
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
function parseBreak(
  data: unknown,
  isPerson: (seat: unknown) => boolean,
): Break | null | undefined {
  if (data === null) return null;
  if (!isRecord(data)) return undefined;
  const { msLeft, ready } = data;
  if (msLeft !== null && !(isCount(msLeft) && msLeft <= BREAK_MS)) return undefined;
  if (!isSeatList(ready) || !ready.every(isPerson)) return undefined;
  return { msLeft, ready };
}

/** Returns undefined if it is not valid, because null means that there is no vote. */
function parseVote(data: unknown, isPerson: (seat: unknown) => boolean): Vote | null | undefined {
  if (data === null) return null;
  if (!isRecord(data)) return undefined;
  const { id, votes, winner, msLeft } = data;
  const choices = parseList(data.choices, parseChoice);
  if (!isCount(id) || choices?.length !== CHOICE_COUNT) return undefined;
  if (!Array.isArray(votes) || votes.length !== CHOICE_COUNT || !votes.every(isSeatList)) return undefined;
  // Everyone has one vote.
  const voters = votes.flat();
  if (!voters.every(isPerson) || new Set(voters).size !== voters.length) return undefined;
  if (winner !== null && !(isCount(winner) && winner < CHOICE_COUNT)) return undefined;
  if (!isCount(msLeft) || msLeft > VOTE_MS) return undefined;
  return { id, choices, votes, winner, msLeft };
}

function parseChoice(data: unknown): Choice | null {
  const setup = parseSetup(data);
  if (!setup) return null;
  const { hasCrates, zones, hasSpecialCells } = data as Record<string, unknown>;
  if (typeof hasCrates !== 'boolean' || typeof hasSpecialCells !== 'boolean') return null;
  return isOneOf(ZONE_CHOICES, zones) ? { ...setup, hasCrates, zones, hasSpecialCells } : null;
}

function parseLobbyScore(data: unknown, seatCount: number): SeatScore | null {
  const score = parseScore(data);
  if (!score) return null;
  const { seat } = data as { seat: unknown };
  return seat === null || (isCount(seat) && seat < seatCount) ? { ...score, seat } : null;
}

function parseKeptScore(data: unknown): KeptScore | null {
  const score = parseScore(data);
  if (!score) return null;
  const { owner, lastStart } = data as { owner: unknown; lastStart: unknown };
  if (!isCount(lastStart) || !isOwner(owner)) return null;
  return score.isAI === (typeof owner === 'number') ? { ...score, owner, lastStart } : null;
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
  const { members, order, seats, pausesUsed, lastGameId } = data;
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
  if (!isOwnerList(order)) return null;
  const isHere = (owner: Owner) =>
    typeof owner === 'number' || members.some(({ token }) => token === owner);
  if (seats !== null && !(isOwnerList(seats) && seats.every(isHere))) return null;
  return {
    members: members.map(({ name, token, hasLeft }) => ({ name, token, hasLeft })),
    order,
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
  const { gameId, sync, seed, first, hintSeats, trailing, you, names, aiSeats, actions } = data;
  const { away, turnMsLeft } = data;
  const options = parseOptions(data);
  const pause = parsePauseStatus(data);
  if (!options || !pause || !isCount(gameId) || !isCount(sync) || !isCount(you)) return null;
  if (options.mode === 'party' ? !(isCount(seed) && seed < SEEDS) : seed !== null) return null;
  if (!isNameList(names) || names.length < MIN_PLAYERS) return null;
  if (!isCount(first) || first >= names.length) return null;
  if (hintSeats !== null && !isSeatList(hintSeats)) return null;
  if (!isSeatList(trailing) || !trailing.every((seat) => seat < names.length)) return null;
  if (pause.pausedBy !== null && pause.pausedBy >= names.length) return null;
  if (!isSeatList(aiSeats) || new Set(aiSeats).size !== options.aiCount) return null;
  if (!aiSeats.every((seat) => seat < names.length) || aiSeats.length !== options.aiCount) return null;
  if (you >= names.length || aiSeats.includes(you) || !isSeatList(away)) return null;
  if (!Array.isArray(actions) || !actions.every(isWireAction)) return null;
  if (!isCount(turnMsLeft) || turnMsLeft > options.turnSeconds * 1000) return null;
  return {
    ...options,
    ...pause,
    gameId,
    sync,
    seed: seed as number | null,
    first,
    hintSeats,
    trailing,
    you,
    names,
    aiSeats,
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

/** A number for an AI player, or the secret of a person. */
function isOwner(value: unknown): value is Owner {
  return isToken(value) || (isCount(value) && value < MAX_PLAYERS);
}

function isOwnerList(value: unknown): value is Owner[] {
  return Array.isArray(value) && value.length <= MAX_PLAYERS && value.every(isOwner);
}

function isOneOf<T>(known: readonly T[], value: unknown): value is T {
  return known.includes(value as T);
}

function isWireAction(value: unknown): value is WireAction {
  if (typeof value !== 'string') return isCount(value);
  if (isOneOf(['skip', 'handOver', 'hint', 'scatter'], value)) return true;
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
