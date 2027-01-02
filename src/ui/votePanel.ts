import { findLeaders } from '../match/vote';
import type { Choice, Vote } from '../match/vote';
import { playerColor } from '../theme';
import { createBoardPicture, describeBoard, drawBoard, nameBoard } from './boardSetting';
import { Countdown } from './countdown';
import { createElement, query } from './dom';
import { icon } from './icons/icons';
import { describeParty } from './modeSetting';

export interface VoteHandlers {
  onVote(choice: number): void;
  /** The host starts the winner right away. */
  onApproveVote(): void;
  /** The host ends the vote or turns down its result, to choose a game without one. */
  onCancelVote(): void;
}

interface VoteView {
  vote: Vote | null;
  voteEndsAt: number | null;
  /** The seat of the person using this device. */
  you: number | null;
  canManage: boolean;
}

/** Lets everyone in a room vote on the next game, and shows what won. */
export class VotePanel {
  readonly element = createElement(`
    <div class="vote" role="group" aria-label="Vote for the next game" hidden>
      <p class="vote-status">${icon('vote')} <span role="status"></span> <b class="vote-time"></b></p>
      <div class="vote-choices"></div>
      <div class="break-actions">
        <button type="button" class="primary-btn approve-btn">Start Now</button>
        <button type="button" class="secondary-btn cancel-btn"></button>
      </div>
    </div>
  `);
  private readonly status = query(this.element, '[role=status]');
  private readonly time = query(this.element, '.vote-time');
  private readonly choices = query(this.element, '.vote-choices');
  private readonly approveButton = query(this.element, '.approve-btn');
  private readonly cancelButton = query(this.element, '.cancel-btn');
  private readonly countdown = new Countdown((msLeft) => {
    const seconds = Math.ceil(msLeft / 1000);
    this.time.textContent = this.isOver ? `Starts in ${seconds}` : String(seconds);
  });
  /** Of the vote that has buttons already. They stay, so that updates do not interrupt anyone. */
  private shownId: number | null = null;
  private buttons: HTMLButtonElement[] = [];
  private isOver = false;

  constructor(private readonly handlers: VoteHandlers) {
    this.approveButton.addEventListener('click', () => handlers.onApproveVote());
    this.cancelButton.addEventListener('click', () => handlers.onCancelVote());
  }

  update({ vote, voteEndsAt, you, canManage }: VoteView) {
    this.element.hidden = !vote;
    this.isOver = vote !== null && vote.winner !== null;
    this.countdown.set(voteEndsAt);
    if (!vote) {
      this.shownId = null;
      return;
    }
    if (vote.id !== this.shownId) this.rebuild(vote);
    const { votes, winner } = vote;
    const { isOver } = this;
    const voters = votes.flat().length;
    this.status.textContent = isOver
      ? describeWinner(vote)
      : `Vote for the next game${voters ? ` (${voters} voted)` : ''}`;
    this.element.classList.toggle('is-over', isOver);
    this.buttons.forEach((button, i) => {
      const isYours = you !== null && votes[i].includes(you);
      button.disabled = isOver;
      button.classList.toggle('won', winner === i);
      button.setAttribute('aria-pressed', String(isYours));
      const dots = votes[i].map((seat) => {
        const dot = createElement('<span class="player-dot"></span>');
        dot.style.setProperty('--player-color', playerColor(seat));
        return dot;
      });
      const voted = query(button, '.voters');
      voted.replaceChildren(...dots);
      voted.ariaLabel = `${dots.length} vote${dots.length === 1 ? '' : 's'}`;
    });
    this.approveButton.hidden = !canManage || !isOver;
    this.cancelButton.hidden = !canManage;
    this.cancelButton.textContent = isOver ? 'Reject' : 'Cancel Vote';
  }

  private rebuild({ id, choices }: Vote) {
    this.shownId = id;
    this.buttons = choices.map((choice, i) => {
      const button = createElement(`
        <button type="button">
          <b>${nameBoard(choice)}</b>
          <span class="vote-mode">${choice.mode === 'party' ? `${icon('party')} Party` : 'Classic'}</span>
          <small>${describeExtras(choice)}</small>
          <span class="voters" role="img"></span>
        </button>
      `) as HTMLButtonElement;
      const picture = createBoardPicture();
      drawBoard(picture, choice);
      button.prepend(picture);
      button.addEventListener('click', () => this.handlers.onVote(i));
      return button;
    });
    this.choices.replaceChildren(...this.buttons);
  }
}

function describeExtras(choice: Choice): string {
  return choice.mode === 'party' ? describeParty(choice) : 'No luck involved';
}

/** Such as "The 7×7 Ring board wins.", or how else it was decided. */
function describeWinner({ choices, votes, winner }: Vote): string {
  const board = describeBoard(choices[winner!]);
  if (votes.flat().length === 0) return `Nobody voted, so luck picked the ${board}.`;
  return findLeaders(votes).length > 1 ? `A tie, so luck picked the ${board}.` : `The ${board} wins.`;
}
