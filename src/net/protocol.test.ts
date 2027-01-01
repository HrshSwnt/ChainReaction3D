import { describe, expect, it } from 'vitest';
import { parseHostMessage, restoreGame } from './protocol';
import { createRoomCode, createRoomLink, parseRoomCode } from './roomCode';

const game = {
  gameId: 1,
  you: 1,
  boardSize: 5,
  aiCount: 1,
  names: ['A', 'B', 'C'],
  moves: [0, 1],
  away: [],
  turnMsLeft: 30_000,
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
  it('accepts a valid game and replays its moves', () => {
    const message = parseHostMessage({ type: 'game', game });
    expect(message).toEqual({ type: 'game', game });
    expect(restoreGame(game)!.moves).toHaveLength(2);
  });

  it.each([
    { names: ['A'] },
    { names: ['A', 'B', 'a name that is far too long'] },
    { names: Array(7).fill('A') },
    { boardSize: 1000 },
    { you: 2 }, // An AI seat
    { aiCount: -1 },
    { aiCount: 9 },
    { moves: [0.5] },
    { moves: 'none' },
    { away: [40] },
    { turnMsLeft: 31_000 },
    { turnMsLeft: -1 },
    { turnMsLeft: undefined },
  ])('ignores a game with %j', (change) => {
    expect(parseHostMessage({ type: 'game', game: { ...game, ...change } })).toBeNull();
  });

  it('does not replay a game that breaks the rules', () => {
    expect(restoreGame({ ...game, moves: [0, 0] })).toBeNull();
    expect(restoreGame({ ...game, moves: [99] })).toBeNull();
  });
});
