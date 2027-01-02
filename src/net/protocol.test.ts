import { describe, expect, it } from 'vitest';
import { POWER_UPS } from '../game/types';
import type { Action } from '../game/types';
import { fromWire, parseGuestMessage, parseHostMessage, restoreGame, toWire } from './protocol';
import { createRoomCode, createRoomLink, parseRoomCode } from './roomCode';

const game = {
  gameId: 1,
  sync: 2,
  seed: null,
  first: 0,
  you: 1,
  mode: 'classic' as const,
  hidePowerUps: false,
  hasCrates: true,
  zones: 'mixed' as const,
  hasSpecialCells: true,
  boardSize: 5,
  boardShape: 'l' as const,
  aiCount: 1,
  difficulty: 'hard' as const,
  turnSeconds: 30,
  timeUp: 'next' as const,
  hintLimit: 3 as const,
  hintsFor: 'behind' as const,
  hintSeats: [0, 2],
  stackSize: 3 as const,
  usesPerTurn: 2 as const,
  hasCatchUp: true,
  trailing: [1],
  gameCount: 3,
  surprise: 'none',
  hasVotes: false,
  scoring: 'wins' as const,
  names: ['A', 'B', 'C'],
  aiSeats: [2],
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

const tally = { points: 2, wins: 1 };
const feats = { chain: 9, captures: 20, comeback: null };
const score = { name: 'Hana', isAI: false, game: null, series: tally, room: tally, trophies: 1, feats };

describe('messages from a host', () => {
  it('accepts a valid game and replays it', () => {
    const message = parseHostMessage({ type: 'game', game });
    expect(message).toEqual({ type: 'game', game });
    expect(restoreGame(game)!.moves).toHaveLength(3);
  });

  it.each([
    { mode: 'chaos' },
    { stackSize: 4 },
    { stackSize: undefined },
    { usesPerTurn: 0 },
    { stackSize: 1 }, // Fewer than can be used per turn
    { hasCatchUp: 1 },
    { trailing: null },
    { trailing: [3] }, // Nobody has that seat
    { mode: 'party' }, // Without a seed
    { seed: 5 }, // In a Classic game
    { mode: 'party', seed: 2 ** 32 },
    { mode: 'party', seed: 0.5 },
    { hidePowerUps: 'yes' },
    { zones: 'walls' },
    { hasSpecialCells: 1 },
    { hasCrates: 'no' },
    { hasCrates: undefined },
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
    { aiSeats: undefined },
    { aiSeats: [] },
    { aiSeats: [1] }, // That is us
    { aiSeats: [3] },
    { aiCount: 2, aiSeats: [2, 2] },
    { hasVotes: undefined },
    { difficulty: 'impossible' },
    { difficulty: undefined },
    { first: 3 },
    { first: undefined },
    { gameCount: 4 },
    { surprise: 'size' },
    { scoring: 'captures' },
    { actions: [0.5] },
    { actions: ['win'] },
    { actions: 'none' },
    { turnSeconds: 31 },
    { timeUp: 'explode' },
    { hintLimit: 4 },
    { hintLimit: 'all' },
    { hintLimit: undefined },
    { hintsFor: 'leaders' },
    { hintsFor: undefined },
    { hintSeats: [6] },
    { hintSeats: 1 },
    { hintSeats: undefined },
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
        { name: 'Hana', token: 'a', hasLeft: false },
        { name: 'Ada', token: 'b', hasLeft: true },
      ],
      order: ['b', 2, 'a'],
      seats: ['a', 'b', 0],
      pausesUsed: [0, 2, 0],
      lastGameId: 4,
      scores: [{ ...score, owner: 'a', lastStart: 4 }],
      series: null,
      past: [{ mode: 'party', boardSize: 7, boardShape: 'ring' }],
    };
    const parse = (change: object) =>
      parseHostMessage({ type: 'succession', succession: { ...succession, ...change } });
    expect(parse({})).toEqual({ type: 'succession', succession });
    expect(parse({ seats: null })).not.toBeNull();
    expect(parseHostMessage({ type: 'succession', succession: null })).not.toBeNull();
    for (const change of [
      { members: [{ name: 'Hana', hasLeft: false }] },
      { members: [{ name: 'Hana', token: '', hasLeft: false }] },
      { members: [{ name: 'Hana', token: 'a' }] },
      { scores: [{ ...score, lastStart: 4 }] },
      { scores: [{ ...score, owner: 1, lastStart: 4 }] }, // Only AI players are numbered
      { scores: [{ ...score, owner: 'a' }] },
      { series: undefined },
      { past: undefined },
      { past: [{ mode: 'party', boardSize: 6, boardShape: 'ring' }] },
      { members: 'Hana' },
      { seats: ['a', 'c'] }, // Not a member
      { seats: ['a', 6] },
      { order: undefined },
      { order: [''] },
      { order: Array(7).fill(0) },
      { pausesUsed: [-1] },
      { lastGameId: '4' },
    ]) {
      expect(parse(change)).toBeNull();
    }
    expect(parseHostMessage({ type: 'succession' })).toBeNull();
    expect(parseHostMessage({ type: 'handOff' })).toBeNull();
  });

  it('accepts a lobby only if every AI player has a name', () => {
    const choice = {
      ...{ mode: 'party', boardSize: 7, boardShape: 'l' },
      ...{ hasCrates: true, zones: 'mixed', hasSpecialCells: false },
    };
    const lobby = {
      ...{ mode: 'party', hidePowerUps: true, hasCrates: false, zones: 'clear', hasSpecialCells: true },
      ...{ stackSize: 0, usesPerTurn: 1, hasCatchUp: true },
      ...{ boardSize: 5, boardShape: 'ring', aiCount: 1, difficulty: 'easy', turnSeconds: 0, timeUp: 'ai' },
      ...{ hintLimit: 'unlimited', hintsFor: 'all', gameCount: 5, surprise: 'all', hasVotes: true },
      ...{ scoring: 'points', inGame: false, coHost: null },
      ...{ players: ['Hana'], you: 1, first: 0, startsVote: true, aiNames: ['Joe'], order: [1, 0] },
      scores: [{ ...score, seat: 0 }, { ...score, isAI: true, game: tally, seat: null }],
      series: { length: 5, played: 2 },
      break: { msLeft: 4000, ready: [1] },
      vote: { id: 1, choices: Array(3).fill(choice), votes: [[], [1], []], winner: null, msLeft: 9000 },
    };
    const parse = (change: object) =>
      parseHostMessage({ type: 'lobby', lobby: { ...lobby, ...change } });
    expect(parse({})).toEqual({ type: 'lobby', lobby });
    const alone = { aiCount: 0, aiNames: [], order: [0], you: 0, break: null, vote: null };
    expect(parse(alone)).not.toBeNull();
    for (const aiNames of [[], ['Joe', 'Ada'], [3], undefined]) {
      expect(parse({ aiNames })).toBeNull();
    }
    expect(parse({ players: [] })).toBeNull();
    expect(parse({ mode: undefined })).toBeNull();
    expect(parse({ hidePowerUps: undefined })).toBeNull();
    expect(parse({ zones: true })).toBeNull();
    expect(parse({ hasSpecialCells: undefined })).toBeNull();
    expect(parse({ hasCrates: undefined })).toBeNull();

    expect(parse({ series: null, break: null, scores: [] })).not.toBeNull();
    expect(parse({ break: { msLeft: null, ready: [] } })).not.toBeNull();
    for (const change of [
      { series: { length: 4, played: 0 } },
      { series: { length: 5, played: 6 } },
      { series: undefined },
      { break: { msLeft: 1e6, ready: [] } },
      { break: { msLeft: 0, ready: [0] } }, // An AI player
      { you: 0 },
      { you: 2 },
      { first: 2 },
      { first: undefined },
      { order: [0] },
      { order: [1, 1] },
      { order: undefined },
      { hasVotes: undefined },
      { startsVote: undefined },
      { vote: undefined },
      { vote: { ...lobby.vote, id: undefined } },
      { vote: { ...lobby.vote, choices: [choice, choice] } },
      { vote: { ...lobby.vote, choices: [choice, choice, { ...choice, zones: 'walls' }] } },
      { vote: { ...lobby.vote, votes: [[1], [1], []] } }, // Twice
      { vote: { ...lobby.vote, votes: [[0], [], []] } }, // An AI player
      { vote: { ...lobby.vote, votes: [[], []] } },
      { vote: { ...lobby.vote, winner: 3 } },
      { vote: { ...lobby.vote, msLeft: 1e6 } },
      { break: undefined },
      { scores: undefined },
      { scores: [{ ...score, seat: 2 }] },
      { scores: [{ ...score, seat: 0, feats: undefined }] },
      { scores: [{ ...score, seat: 0, feats: { ...feats, chain: 'long' } }] },
      { scores: [{ ...score, seat: 0, feats: { ...feats, comeback: 100 } }] },
      { scores: [score] },
      { scores: [{ ...score, seat: 0, room: { points: -1, wins: 0 } }] },
      { scores: [{ ...score, seat: 0, name: 'a name that is far too long' }] },
      { scores: Array(21).fill({ ...score, seat: 0 }) },
    ]) {
      expect(parse(change)).toBeNull();
    }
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

  it('accepts a vote only for a choice that exists', () => {
    const vote = { type: 'vote', voteId: 2, choice: 1 };
    expect(parseGuestMessage(vote)).toEqual(vote);
    for (const change of [{ choice: 3 }, { choice: -1 }, { choice: '1' }, { voteId: undefined }]) {
      expect(parseGuestMessage({ ...vote, ...change })).toBeNull();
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
    'hint',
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
    ...['fuse:1.5', 'fuse:-1', 'fuse:1000', 'fuse:1:2', 'fuse:1\n', 'FUSE:1', 'win:1', 'hint:1'],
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
    const options = { stackSize: 3, usesPerTurn: 2, hasCatchUp: true, trailing: [1] };
    expect(restoreGame(party)!.party).toMatchObject(options);
    expect(restoreGame({ ...party, zones: 'none' })!.party!.zones).toBe('none');
    expect(restoreGame({ ...party, hasCrates: false })!.party!.hasCrates).toBe(false);
    expect(restoreGame({ ...party, actions: ['scatter'] })).toBeNull();
    expect(restoreGame({ ...game, actions: ['scatter'] })).toBeNull();
  });
});
