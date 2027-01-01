import { describe, expect, it } from 'vitest';
import { POWER_UPS } from '../game/types';
import type { Action } from '../game/types';
import { fromWire, parseGuestMessage, parseHostMessage, restoreGame, toWire } from './protocol';
import { createRoomCode, createRoomLink, parseRoomCode } from './roomCode';

const game = {
  gameId: 1,
  sync: 2,
  seed: null,
  you: 1,
  mode: 'classic' as const,
  hidePowerUps: false,
  zones: 'mixed' as const,
  hasSpecialCells: true,
  boardSize: 5,
  boardShape: 'l' as const,
  aiCount: 1,
  difficulty: 'hard' as const,
  turnSeconds: 30,
  timeUp: 'next' as const,
  names: ['A', 'B', 'C'],
  actions: [0, 1, 'handOver' as const, 2],
  away: [],
  turnMsLeft: 30_000,
  pausedBy: 1,
  pauseMsLeft: 5000,
  pausesLeft: 2,
};

describe('room codes', () => {
  it('can be read back from a code, a spaced code or a link', () => {
    for (let i = 0; i < 50; i++) {
      const code = createRoomCode();
      expect(parseRoomCode(code)).toBe(code);
      expect(parseRoomCode(` ${code.slice(0, 2)} ${code.slice(2).toLowerCase()} `)).toBe(code);
      const link = createRoomLink('https://example.com/game/#room=OLD22', code);
      expect(link).toBe(`https://example.com/game/#room=${code}`);
      expect(parseRoomCode(link)).toBe(code);
    }
  });

  it.each(['', 'ABCD', 'ABCDEF', 'ABC0D', '<b>ab'])('rejects %j', (text) => {
    expect(parseRoomCode(text)).toBeNull();
  });
});

describe('messages from a host', () => {
  it('accepts a valid game and replays it', () => {
    const message = parseHostMessage({ type: 'game', game });
    expect(message).toEqual({ type: 'game', game });
    expect(restoreGame(game)!.moves).toHaveLength(3);
  });

  it.each([
    { mode: 'chaos' },
    { mode: 'party' }, // Without a seed
    { seed: 5 }, // In a Classic game
    { mode: 'party', seed: 2 ** 32 },
    { mode: 'party', seed: 0.5 },
    { hidePowerUps: 'yes' },
    { zones: 'walls' },
    { hasSpecialCells: 1 },
    { sync: -1 },
    { names: ['A'] },
    { names: ['A', 'B', 'a name that is far too long'] },
    { names: Array(7).fill('A') },
    { boardSize: 1000 },
    { boardShape: 'circle' },
    { boardShape: undefined },
    { you: 2 }, // An AI seat
    { aiCount: -1 },
    { aiCount: 9 },
    { difficulty: 'impossible' },
    { difficulty: undefined },
    { actions: [0.5] },
    { actions: ['win'] },
    { actions: 'none' },
    { turnSeconds: 31 },
    { timeUp: 'explode' },
    { away: [40] },
    { turnMsLeft: 31_000 },
    { turnMsLeft: -1 },
    { pausedBy: 3 },
    { pausedBy: '1' },
    { pauseMsLeft: 1e9 },
    { pausesLeft: -1 },
    { turnMsLeft: undefined },
  ])('ignores a game with %j', (change) => {
    expect(parseHostMessage({ type: 'game', game: { ...game, ...change } })).toBeNull();
  });

  it('accepts only a complete succession', () => {
    const succession = {
      members: [
        { name: 'Hana', token: 'a' },
        { name: 'Ada', token: 'b' },
      ],
      seats: [0, 1],
      pausesUsed: [0, 2, 0],
      lastGameId: 4,
    };
    const parse = (change: object) =>
      parseHostMessage({ type: 'succession', succession: { ...succession, ...change } });
    expect(parse({})).toEqual({ type: 'succession', succession });
    expect(parse({ seats: null })).not.toBeNull();
    expect(parseHostMessage({ type: 'succession', succession: null })).not.toBeNull();
    for (const change of [
      { members: [{ name: 'Hana' }] },
      { members: [{ name: 'Hana', token: '' }] },
      { members: 'Hana' },
      { seats: [0, 2] },
      { pausesUsed: [-1] },
      { lastGameId: '4' },
    ]) {
      expect(parse(change)).toBeNull();
    }
    expect(parseHostMessage({ type: 'succession' })).toBeNull();
    expect(parseHostMessage({ type: 'handOff' })).toBeNull();
  });

  it('accepts a lobby only if every AI player has a name', () => {
    const lobby = {
      ...{ mode: 'party', hidePowerUps: true, zones: 'clear', hasSpecialCells: true },
      ...{ boardSize: 5, boardShape: 'ring', aiCount: 1, difficulty: 'easy', turnSeconds: 0, timeUp: 'ai' },
      ...{ inGame: false, coHost: null },
      ...{ players: ['Hana'], you: 0, aiNames: ['Joe'] },
    };
    const parse = (change: object) =>
      parseHostMessage({ type: 'lobby', lobby: { ...lobby, ...change } });
    expect(parse({})).toEqual({ type: 'lobby', lobby });
    expect(parse({ aiCount: 0, aiNames: [] })).not.toBeNull();
    for (const aiNames of [[], ['Joe', 'Ada'], [3], undefined]) {
      expect(parse({ aiNames })).toBeNull();
    }
    expect(parse({ players: [] })).toBeNull();
    expect(parse({ mode: undefined })).toBeNull();
    expect(parse({ hidePowerUps: undefined })).toBeNull();
    expect(parse({ zones: true })).toBeNull();
    expect(parse({ hasSpecialCells: undefined })).toBeNull();
  });

  it('accepts only known emotes', () => {
    const emote = { type: 'emote', gameId: 1, player: 0, emote: 'laugh' };
    expect(parseHostMessage(emote)).toEqual(emote);
    expect(parseGuestMessage(emote)).toEqual({ type: 'emote', gameId: 1, emote: 'laugh' });
    for (const unknown of ['<b>hi</b>', 'toString', 3, null]) {
      expect(parseHostMessage({ ...emote, emote: unknown })).toBeNull();
      expect(parseGuestMessage({ ...emote, emote: unknown })).toBeNull();
    }
  });

  it('does not replay a game that breaks the rules', () => {
    expect(restoreGame({ ...game, actions: [0, 0] })).toBeNull();
    expect(restoreGame({ ...game, actions: [99] })).toBeNull();
  });
});

describe('actions', () => {
  const at = { x: 3, y: 2 };
  const actions: Action[] = [
    at,
    'skip',
    'handOver',
    ...POWER_UPS.map((pick) => ({ pick })),
    { use: 'double', at },
    { use: 'fuse', at },
    { use: 'steal', at },
    { use: 'shield', at },
    { use: 'grounded', playerId: 2 },
    { use: 'scatter' },
  ];

  it.each(actions)('sends %j and gets it back', (action) => {
    const message = { type: 'action', gameId: 1, sync: 1, index: 0, action: toWire(action, 7) };
    const received = parseGuestMessage(JSON.parse(JSON.stringify(message)));
    expect(received).toEqual(message);
    expect(fromWire(message.action, 7)).toEqual(action);
  });

  it.each([
    ...['', 'pick', 'pick:', 'pick:win', 'pick:toString', 'pick:3', 'scatter:1', 'fuse', 'fuse:x'],
    ...['fuse:1.5', 'fuse:-1', 'fuse:1000', 'fuse:1:2', 'fuse:1\n', 'FUSE:1', 'win:1'],
    ...[{ use: 'scatter' }, ['scatter'], -1, null],
  ])('ignores %j', (action) => {
    const message = { type: 'action', gameId: 1, sync: 1, index: 0, action };
    expect(parseGuestMessage(message)).toBeNull();
    expect(parseHostMessage(message)).toBeNull();
  });

  it('restores a Party game with the same luck', () => {
    const party = { ...game, mode: 'party' as const, seed: 7, actions: [10, 0, 20, 10] };
    expect(parseHostMessage({ type: 'game', game: party })).toEqual({ type: 'game', game: party });
    expect(restoreGame(party)).toEqual(restoreGame(party));
    expect(restoreGame(party)!.party).toMatchObject({ seed: 7, zones: 'mixed' });
    expect(restoreGame({ ...party, zones: 'none' })!.party!.zones).toBe('none');
    expect(restoreGame({ ...party, actions: ['scatter'] })).toBeNull();
    expect(restoreGame({ ...game, actions: ['scatter'] })).toBeNull();
  });
});
