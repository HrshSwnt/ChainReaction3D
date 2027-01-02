import { describe, expect, it } from 'vitest';
import type { Vote } from '../match/vote';
import { isVoteMissing } from './voteNotice';

describe('the notice of a vote', () => {
  const vote: Vote = { id: 1, choices: [], votes: [[0], [], []], winner: null, msLeft: 9000 };

  it('is for those who have not voted yet', () => {
    expect(isVoteMissing({ vote, you: 1 })).toBe(true);
    expect(isVoteMissing({ vote, you: 0 })).toBe(false);
  });

  it('is gone once the vote is over, or without one', () => {
    expect(isVoteMissing({ vote: { ...vote, winner: 0 }, you: 1 })).toBe(false);
    expect(isVoteMissing({ vote: null, you: 1 })).toBe(false);
  });

  it('is not for those who cannot vote', () => {
    expect(isVoteMissing({ vote, you: null })).toBe(false);
  });
});
