import type { HudStatus } from '../app/controller';
import type { GameState } from '../game/types';
import type { Lobby } from '../net/protocol';
import { Countdown } from './countdown';
import { createElement, query } from './dom';
import { Standings, hasScores } from './standings';

/** Covers the board while the game is paused, so nobody gets extra time to plan. */
export class PausePanel {
  readonly element = createElement(`
    <div class="pause-panel" role="status">
      <div class="pause-content">
        <h2>Paused</h2>
        <p class="pause-reason"></p>
        <p class="pause-time">Resumes in <span></span></p>
        <button type="button" class="primary-btn">Resume</button>
      </div>
    </div>
  `);
  private readonly reason = query(this.element, '.pause-reason');
  private readonly time = query(this.element, '.pause-time');
  private readonly button = query<HTMLButtonElement>(this.element, 'button');
  private readonly standings = new Standings();
  private hasScores = false;
  private readonly countdown = new Countdown((msLeft) => {
    const seconds = Math.ceil(msLeft / 1000);
    const text = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    query(this.time, 'span').textContent = text;
  });

  constructor(onResume: () => void) {
    this.button.addEventListener('click', onResume);
    this.button.before(this.standings.element);
    this.hide();
  }

  /** The score is shown to read during a pause. */
  setRoom(lobby: Lobby) {
    this.hasScores = hasScores(lobby);
    this.standings.update(lobby);
  }

  update(state: GameState, { pause, you, pausesLeft, online }: HudStatus) {
    this.element.hidden = pause === null;
    this.standings.element.hidden = !online || !this.hasScores;
    this.countdown.set(pause?.endsAt ?? null);
    if (!pause) return;

    this.time.hidden = pause.endsAt === null;
    this.button.hidden = !pause.canResume;
    this.reason.hidden = pause.by === null;
    if (pause.by === null) return;
    // Names come from other people, so they are only ever inserted as text.
    const { name } = state.players[pause.by];
    if (pause.by === you) {
      this.reason.textContent = `You have ${pausesLeft || 'no'} ${pausesLeft === 1 ? 'pause' : 'pauses'} left.`;
    } else {
      const hint = pause.canResume ? '' : ' Only they or the host can resume it.';
      this.reason.textContent = `${name} paused the game.${hint}`;
    }
  }

  hide() {
    this.element.hidden = true;
    this.countdown.set(null);
  }
}
