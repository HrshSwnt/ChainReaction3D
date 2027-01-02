import type { Emote } from '../game/emotes';
import type { Player } from '../game/types';
import { isSeriesOn } from '../match/contest';
import type { Match } from '../match/contest';
import { AwardList } from './awardList';
import { describeBoard } from './boardSetting';
import { Countdown } from './countdown';
import { createElement, query } from './dom';
import { withIcons } from './icons/icons';
import { VotePanel } from './votePanel';
import type { VoteHandlers } from './votePanel';
import { Standings, describeSeriesWinner, hasScores } from './standings';

/** A game, or its result, along with what it is part of. */
export interface MatchView {
  match: Match;
  /** Everyone in the room, host first, or null on one device. */
  people: readonly string[] | null;
  /** Whether whoever uses this device decides what happens next. */
  canManage: boolean;
  canStart: boolean;
  /** When the next game of a series starts, or null if nothing is counting down to that. */
  nextGameAt: number | null;
  /** When the vote is over, or its winner starts. Null without one. */
  voteEndsAt: number | null;
  /** Whether another game comes after a vote. */
  startsVote: boolean;
}

export interface GameOverHandlers extends VoteHandlers {
  /** Back to the menu, or to the room. */
  onContinue(): void;
  /** Starts another game, or another series. */
  onStart(): void;
  /** Does not need the rest of the break. */
  onReady(): void;
  onHold(): void;
  onEndSeries(): void;
  onClearScore(): void;
}

/** Announces the winner over the finished board, with the score and the way to the next game. */
export class GameOverPanel {
  readonly element = createElement(`
    <div class="gameover-panel">
      <div class="gameover-content">
        <h2 role="status"></h2>
        <div class="match-result">
          <p class="next-setup"></p>
          <p class="next-game" role="status"></p>
          <div class="break-actions">
            <button type="button" class="primary-btn ready-btn"></button>
            <button type="button" class="secondary-btn hold-btn">Hold</button>
            <button type="button" class="secondary-btn end-btn">End Series</button>
          </div>
        </div>
        <button type="button" class="primary-btn again-btn">Play Again</button>
        <div class="end-actions">
          <button type="button" class="primary-btn continue-btn"></button>
          <button type="button" class="text-btn clear-btn">Clear Score</button>
        </div>
      </div>
    </div>
  `);
  private readonly title = query(this.element, 'h2');
  private readonly matchResult = query(this.element, '.match-result');
  private readonly nextSetup = query(this.element, '.next-setup');
  private readonly nextGame = query(this.element, '.next-game');
  private readonly breakActions = query(this.element, '.break-actions');
  private readonly readyButton = query<HTMLButtonElement>(this.element, '.ready-btn');
  private readonly holdButton = query(this.element, '.hold-btn');
  private readonly endButton = query(this.element, '.end-btn');
  private readonly againButton = query<HTMLButtonElement>(this.element, '.again-btn');
  private readonly continueButton = query(this.element, '.continue-btn');
  private readonly clearButton = query(this.element, '.clear-btn');
  private readonly standings = new Standings();
  private readonly awards = new AwardList();
  private readonly vote: VotePanel;
  private readonly countdown = new Countdown((msLeft) => {
    this.nextGame.textContent = `Next game starts in ${Math.ceil(msLeft / 1000)}`;
  });
  private winnerName = '';
  private view: MatchView | null = null;

  constructor(handlers: GameOverHandlers) {
    this.vote = new VotePanel(handlers);
    this.matchResult.prepend(this.standings.element, this.awards.element, this.vote.element);
    this.continueButton.addEventListener('click', handlers.onContinue);
    this.againButton.addEventListener('click', handlers.onStart);
    this.readyButton.addEventListener('click', handlers.onReady);
    this.holdButton.addEventListener('click', handlers.onHold);
    this.endButton.addEventListener('click', handlers.onEndSeries);
    this.clearButton.addEventListener('click', handlers.onClearScore);
  }

  setResult(winnerName: string) {
    this.winnerName = winnerName;
    this.refresh();
  }

  showEmote(player: Player, emote: Emote) {
    this.standings.showEmote(player, emote);
  }

  setMatch(view: MatchView) {
    this.view = view;
    this.refresh();
  }

  private refresh() {
    if (!this.view) return;
    const { match, people, canManage, canStart, nextGameAt, voteEndsAt, startsVote } = this.view;
    // Whatever else there is to do waits until the vote is over.
    const isVoting = match.vote !== null;
    const isGoingOn = isSeriesOn(match);
    const canRestart = canManage && !isGoingOn && !isVoting;
    this.vote.update({ vote: match.vote, voteEndsAt, you: match.you, canManage });
    this.title.textContent = this.describeResult(match);
    this.standings.update(match);
    this.awards.update(match);
    this.againButton.hidden = !canRestart;
    this.againButton.disabled = !canStart;
    this.againButton.textContent = startsVote ? 'Start Vote' : 'Play Again';
    this.continueButton.hidden = isGoingOn && canManage;
    this.continueButton.textContent = people ? 'Back to Room' : 'Back to Menu';
    // Only the most likely choice stands out.
    const isMain = !canRestart && !isGoingOn && !isVoting;
    this.continueButton.classList.toggle('primary-btn', isMain);
    this.continueButton.classList.toggle('text-btn', !isMain);
    this.clearButton.hidden = !canManage || !hasScores(match) || isVoting;
    this.countdown.set(isGoingOn ? nextGameAt : null);
    this.nextGame.hidden = this.breakActions.hidden = !isGoingOn || isVoting;
    this.nextSetup.hidden = !isGoingOn || isVoting || match.surprise === 'none';
    if (!isGoingOn || isVoting) return;

    this.nextSetup.innerHTML = withIcons(describeNext(match));
    if (nextGameAt === null) {
      this.nextGame.textContent =
        match.break && people
          ? `${people[0]} is holding the series.`
          : 'The next game is coming up…';
    }
    this.readyButton.hidden = nextGameAt === null;
    this.holdButton.hidden = !canManage || nextGameAt === null;
    this.endButton.hidden = !canManage;
    const isReady = match.you !== null && match.break !== null && match.break.ready.includes(match.you);
    this.readyButton.disabled = isReady;
    // Nobody else has to be asked on one device.
    if (!people) this.readyButton.textContent = 'Start Now';
    else if (!isReady) this.readyButton.textContent = 'Ready';
    else this.readyButton.textContent = `${match.break!.ready.length} of ${people.length} Ready`;
  }

  private describeResult(match: Match): string {
    const { series } = match;
    if (!series?.played) return `${this.winnerName} Wins!`;
    if (isSeriesOn(match)) return `${this.winnerName} wins game ${series.played} of ${series.length}`;
    return describeSeriesWinner(match);
  }
}

/** Such as "Next: 7×7 Ring board", with the mode if that changes as well. */
function describeNext(match: Match): string {
  const mode = match.mode === 'party' ? 'Party' : 'Classic';
  return `{surprise} Next: ${match.surprise === 'all' ? `${mode}, ` : ''}${describeBoard(match)}`;
}
