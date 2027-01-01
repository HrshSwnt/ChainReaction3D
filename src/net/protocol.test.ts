import { describe, expect, it } from 'vitest';
import { parseGuestMessage, parseHostMessage, restoreGame } from './protocol';
import { createRoomCode, createRoomLink, parseRoomCode } from './roomCode';

const game = {
  gameId: 1,
  you: 1,
  boardSize: 5,
  boardShape: 'l' as const,
  aiCount: 1,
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
    { names: ['A'] },
    { names: ['A', 'B', 'a name that is far too long'] },
    { names: Array(7).fill('A') },
    { boardSize: 1000 },
    { boardShape: 'circle' },
    { boardShape: undefined },
    { you: 2 }, // An AI seat
    { aiCount: -1 },
    { aiCount: 9 },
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
      ...{ boardSize: 5, boardShape: 'ring', aiCount: 1, turnSeconds: 0, timeUp: 'ai' },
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
