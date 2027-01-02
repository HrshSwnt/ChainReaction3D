import type { Vote } from '../match/vote';
import { Countdown } from './countdown';
import { createElement, query } from './dom';
import { icon } from './icons/icons';

interface VoteNoticeView {
  vote: Vote | null;
  voteEndsAt: number | null;
  /** The seat of the person using this device. */
  you: number | null;
}

/**
 * Tells someone about a vote that a window covers, in place of the window's title. Tapping it
 * leads to the vote.
 */
export class VoteNotice {
  // Only the words are read out, and not every second that passes.
  readonly element = createElement(`
    <div class="vote-notice" role="status" hidden>
      <button type="button">
        ${icon('vote')} <span>Vote now</span> <b aria-hidden="true"></b>
      </button>
    </div>
  `);
  private readonly time = query(this.element, 'b');
  private readonly countdown = new Countdown((msLeft) => {
    this.time.textContent = String(Math.ceil(msLeft / 1000));
  });

  constructor(onOpen: () => void) {
    query(this.element, 'button').addEventListener('click', onOpen);
  }

  update(view: VoteNoticeView | null) {
    const isNeeded = view !== null && isVoteMissing(view);
    this.element.hidden = !isNeeded;
    this.countdown.set(isNeeded ? view.voteEndsAt : null);
  }
}

/** Whether this person could still vote, and has not done so yet. */
export function isVoteMissing({ vote, you }: Pick<VoteNoticeView, 'vote' | 'you'>): boolean {
  return vote !== null && vote.winner === null && you !== null && !vote.votes.flat().includes(you);
}
