import { TURN_MS } from '../app/session';
import { BOARD_SIZES } from '../app/settings';
import { MAX_PLAYERS, MIN_PLAYERS, createGame, playMove } from '../game/engine';
import { MAX_NAME_LENGTH } from '../game/names';
import type { GameState, Position } from '../game/types';

/** Increase when a change would stop older pages from playing with newer ones. */
export const PROTOCOL_VERSION = 2;

/** What the host chooses for the next game. */
export interface RoomOptions {
  boardSize: number;
  aiCount: number;
  turnTimer: boolean;
}

export interface Lobby extends RoomOptions {
  /** People in the room, host first. */
  players: string[];
  /** Index in `players` of whoever receives this. */
  you: number;
  /** Whether a game is under way. */
  inGame: boolean;
}

/** A whole game so far. Moves are deterministic, so replaying them gives the board. */
export interface GameSnapshot {
  /** Tells apart messages from different games in the same room. */
  gameId: number;
  you: number;
  boardSize: number;
  aiCount: number;
  names: string[];
  /** Each move as a cell number: y * boardSize + x. */
  moves: number[];
  away: number[];
  /** How long the current player has left, or null if turns are not timed. */
  turnMsLeft: number | null;
}

export type RejectReason = 'full' | 'started' | 'version' | 'replaced';

export type GuestMessage =
  /** `token` is a secret that lets the same guest reclaim their seat. */
  | { type: 'hello'; version: number; name: string; token: string }
  | { type: 'move'; gameId: number; index: number; cell: number }
  | { type: 'leave' };

export type HostMessage =
  | { type: 'lobby'; lobby: Lobby }
  | { type: 'game'; game: GameSnapshot }
  | { type: 'move'; gameId: number; index: number; cell: number }
  | { type: 'away'; players: number[] }
  | { type: 'rejected'; reason: RejectReason }
  | { type: 'closed' };

export const toCellNumber = ({ x, y }: Position, boardSize: number) => y * boardSize + x;
export const fromCellNumber = (cell: number, boardSize: number): Position => ({
  x: cell % boardSize,
  y: Math.floor(cell / boardSize),
});

/** Trims a name to what the game allows, or returns `fallback` if nothing is left. */
export function cleanName(name: string, fallback: string): string {
  return name.trim().slice(0, MAX_NAME_LENGTH).trim() || fallback;
}

/** Rebuilds a game from a snapshot. Returns null if it breaks the rules. */
export function restoreGame({
  names,
  aiCount,
  boardSize,
  moves,
}: Pick<GameSnapshot, 'names' | 'aiCount' | 'boardSize' | 'moves'>): GameState | null {
  let state = createGame(names.length, aiCount, boardSize, names);
  for (const cell of moves) {
    const result = playMove(state, fromCellNumber(cell, boardSize));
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
      const isValid = isCount(version) && isString(name, 100) && isString(token, 100) && token;
      return isValid ? { type: 'hello', version, name, token } : null;
    }
    case 'move':
      return parseMove(data);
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
    case 'move':
      return parseMove(data);
    case 'away':
      return isSeatList(data.players) ? { type: 'away', players: data.players } : null;
    case 'rejected': {
      const reason = (['full', 'started', 'version', 'replaced'] as const).find(
        (known) => known === data.reason,
      );
      return reason ? { type: 'rejected', reason } : null;
    }
    case 'closed':
      return { type: 'closed' };
    default:
      return null;
  }
}

function parseMove(data: Record<string, unknown>) {
  const { gameId, index, cell } = data;
  if (!isCount(gameId) || !isCount(index) || !isCount(cell)) return null;
  return { type: 'move' as const, gameId, index, cell };
}

function parseLobby(data: unknown): Lobby | null {
  if (!isRecord(data)) return null;
  const { players, you, boardSize, aiCount, turnTimer, inGame } = data;
  if (!isNameList(players) || !isCount(you) || you >= players.length) return null;
  if (!isBoardSize(boardSize) || !isCount(aiCount)) return null;
  if (typeof turnTimer !== 'boolean' || typeof inGame !== 'boolean') return null;
  if (players.length + aiCount > MAX_PLAYERS) return null;
  return { players, you, boardSize, aiCount, turnTimer, inGame };
}

function parseSnapshot(data: unknown): GameSnapshot | null {
  if (!isRecord(data)) return null;
  const { gameId, you, boardSize, aiCount, names, moves, away, turnMsLeft } = data;
  if (!isNameList(names) || names.length < MIN_PLAYERS) return null;
  if (!isCount(gameId) || !isCount(aiCount) || !isCount(you)) return null;
  if (you >= names.length - aiCount) return null;
  if (!isBoardSize(boardSize) || !isSeatList(away)) return null;
  if (!Array.isArray(moves) || !moves.every(isCount)) return null;
  if (turnMsLeft !== null && !(isCount(turnMsLeft) && turnMsLeft <= TURN_MS)) return null;
  return { gameId, you, boardSize, aiCount, names, moves, away, turnMsLeft };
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

function isBoardSize(value: unknown): value is number {
  return BOARD_SIZES.includes(value as number);
}

function isNameList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length >= 1 &&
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
