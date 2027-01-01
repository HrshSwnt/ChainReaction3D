import { describe, expect, it } from 'vitest';
import { greet, reactTo, replyTo } from './aiEmotes';
import { createGame, playAction } from './engine';
import { EMOTE_IDS } from './emotes';
import { parseBoard } from './notation';
import { seededRandom } from './testing';
import type { Action, GameState } from './types';

/** Always speaks, and picks the first option. */
const always = () => 0;
const never = () => 0.999;
const CAPTURE = ['a1 b2 b2 ..', '.. .. .. ..', '.. .. .. ..', '.. .. .. b1'];

/** Player 0's turn, with players 1 and up being AI unless `aiCount` says otherwise. */
function position(rows: string[], playerCount = 2, aiCount = playerCount - 1): GameState {
  const state = createGame(playerCount, aiCount, rows.length);
  const moves = state.players.map(({ id }) => ({ x: 0, y: 0, playerId: id }));
  return { ...state, board: parseBoard(...rows), moves };
}

const react = (state: GameState, action: Action, random = always) =>
  reactTo(action, state, playAction(state, action)!.state, random);

describe('what AI players say', () => {
  it('complains after losing a lot of balls, and ignores small things', () => {
    expect(react(position(CAPTURE), { x: 0, y: 0 })?.playerId).toBe(1);
    expect(react(position(CAPTURE), { x: 0, y: 2 })).toBeNull();
    expect(react(position(CAPTURE), { x: 0, y: 0 }, never)).toBeNull();
  });

  it('has a last word when knocked out, or when it wins', () => {
    const losing = position(['a1 b1 ..', '.. .. ..', '.. .. ..']);
    expect(react(losing, { x: 0, y: 0 })).toEqual({ playerId: 1, emote: 'cry' });

    const winning = { ...position(['b1 a1 ..', '.. .. ..', '.. .. ..']), currentPlayerId: 1 };
    expect(react({ ...winning, moverId: 1 }, { x: 0, y: 0 })).toEqual({
      playerId: 1,
      emote: 'cool',
    });
  });

  it('enjoys being handed a turn, but only if it is the one getting it', () => {
    expect(react(position(CAPTURE), 'handOver')).toEqual({ playerId: 1, emote: 'thanks' });
    expect(react(position(CAPTURE, 3, 1), 'handOver')).toBeNull();
    expect(react(position(CAPTURE), 'skip')?.playerId).toBe(1);

    const handed = playAction(position(CAPTURE), 'handOver')!.state;
    expect(react(handed, { x: 0, y: 2 })).toEqual({ playerId: 1, emote: 'laugh' });
  });

  it('only ever speaks for AI players who are still in', () => {
    const random = seededRandom(5);
    const state = position(['a1 b2 b2 ..', '.. .. .. ..', '.. .. .. ..', 'b1 .. .. d1'], 4, 2);
    // Player 2 is an AI with no balls left.
    for (let i = 0; i < 200; i++) {
      for (const said of [
        greet(state, random),
        replyTo(state, 0, EMOTE_IDS[i % EMOTE_IDS.length], random),
        react(state, { x: 0, y: 0 }, random),
      ]) {
        if (said) expect(said.playerId).toBe(3);
        if (said) expect(EMOTE_IDS).toContain(said.emote);
      }
    }
  });

  it('answers others but not itself, and says nothing in games without AI', () => {
    const state = position(CAPTURE);
    expect(replyTo(state, 0, 'luck', always)).toEqual({ playerId: 1, emote: 'luck' });
    expect(replyTo(state, 1, 'luck', always)).toBeNull();
    const people = position(CAPTURE, 2, 0);
    expect(greet(people, always)).toBeNull();
    expect(replyTo(people, 0, 'luck', always)).toBeNull();
    for (const action of ['skip', 'handOver', { x: 0, y: 0 }] as const) {
      expect(react(people, action)).toBeNull();
    }
  });
});
