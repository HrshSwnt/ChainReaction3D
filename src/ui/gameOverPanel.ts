import type { RoomView } from '../app/online';
import type { Lobby } from '../net/protocol';
import { AwardList } from './awardList';
import { describeBoard } from './boardSetting';
import { Countdown } from './countdown';
import { createElement, query } from './dom';
import { Standings, describeSeriesWinner, hasScores, isSeriesOn } from './standings';

export interface GameOverHandlers {
  /** Back to the menu, or to the room. */
  onContinue(): void;
  /** Starts another game, or another series, in the same room. */
  onStart(): void;
  /** Does not need the rest of the break. */
  onReady(): void;
  onHold(): void;
  onEndSeries(): void;
  onClearScore(): void;
}

/**
 * Announces the winner over the finished board. Online, it also shows the score, and the way to
 * the next game.
 */
export class GameOverPanel {
  readonly element = createElement(`
    <div class="gameover-panel">
      <div class="gameover-content">
        <h2 role="status"></h2>
        <div class="room-result">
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
  private readonly roomResult = query(this.element, '.room-result');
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
  private readonly countdown = new Countdown((msLeft) => {
    this.nextGame.textContent = `Next game starts in ${Math.ceil(msLeft / 1000)}`;
  });
  private winnerName = '';
  private online = false;
  private room: RoomView | null = null;

  constructor(handlers: GameOverHandlers) {
    this.roomResult.prepend(this.standings.element, this.awards.element);
    this.continueButton.addEventListener('click', handlers.onContinue);
    this.againButton.addEventListener('click', handlers.onStart);
    this.readyButton.addEventListener('click', handlers.onReady);
    this.holdButton.addEventListener('click', handlers.onHold);
    this.endButton.addEventListener('click', handlers.onEndSeries);
    this.clearButton.addEventListener('click', handlers.onClearScore);
  }

  setResult(winnerName: string, online: boolean) {
    this.winnerName = winnerName;
    this.online = online;
    this.refresh();
  }

  setRoom(room: RoomView) {
    this.room = room;
    this.refresh();
  }

  private refresh() {
    const room = this.online ? this.room : null;
    const isGoingOn = room !== null && isSeriesOn(room.lobby);
    const canRestart = room !== null && room.isHost && !isGoingOn;
    this.title.textContent = this.describeResult();
    this.roomResult.hidden = !room;
    this.element.classList.toggle('with-score', room !== null);
    this.againButton.hidden = !canRestart;
    this.againButton.disabled = !room?.canStart;
    this.continueButton.hidden = isGoingOn && room.isHost;
    this.continueButton.textContent = room ? 'Back to Room' : 'Play Again';
    // Only the most likely choice stands out.
    const isMain = !canRestart && !isGoingOn;
    this.continueButton.classList.toggle('primary-btn', isMain);
    this.continueButton.classList.toggle('text-btn', !isMain);
    this.clearButton.hidden = !room?.isHost || !hasScores(room.lobby);
    this.countdown.set(isGoingOn ? room.nextGameAt : null);
    this.nextGame.hidden = this.breakActions.hidden = !isGoingOn;
    this.nextSetup.hidden = !isGoingOn || room.lobby.surprise === 'none';
    if (!room) return;

    const { lobby, isHost, nextGameAt } = room;
    const { break: nextBreak, players, you } = lobby;
    this.standings.update(lobby);
    this.awards.update(lobby);
    if (!isGoingOn) return;
    this.nextSetup.textContent = describeNext(lobby);
    if (nextGameAt === null) {
      this.nextGame.textContent = nextBreak
        ? `${players[0]} is holding the series.`
        : 'The next game is coming up…';
    }
    const isReady = nextBreak !== null && nextBreak.ready.includes(you);
    this.readyButton.hidden = nextGameAt === null;
    this.readyButton.disabled = isReady;
    this.readyButton.textContent = isReady
      ? `${nextBreak.ready.length} of ${players.length} Ready`
      : 'Ready';
    this.holdButton.hidden = !isHost || nextGameAt === null;
    this.endButton.hidden = !isHost;
  }

  private describeResult(): string {
    const lobby = this.online ? this.room?.lobby : null;
    const { series } = lobby ?? {};
    if (!lobby || !series?.played) return `${this.winnerName} Wins!`;
    if (isSeriesOn(lobby)) return `${this.winnerName} wins game ${series.played} of ${series.length}`;
    return describeSeriesWinner(lobby);
  }
}

/** Such as "🎲 Next: 7×7 Ring board", with the mode if that changes as well. */
function describeNext(lobby: Lobby): string {
  const mode = lobby.mode === 'party' ? 'Party' : 'Classic';
  return `🎲 Next: ${lobby.surprise === 'all' ? `${mode}, ` : ''}${describeBoard(lobby)}`;
}
