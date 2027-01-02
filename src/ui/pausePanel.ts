import type { HudStatus } from '../app/controller';
import type { Emote } from '../game/emotes';
import type { GameState, Player } from '../game/types';
import type { Match } from '../match/contest';
import { THEMES, THEME_IDS } from '../theme';
import type { ThemeId } from '../theme';
import { Countdown } from './countdown';
import { createElement, query } from './dom';
import { PreferenceToggles } from './preferenceToggles';
import type { PreferenceHandlers } from './preferenceToggles';
import { QuitButton } from './quitButton';
import { Standings, hasScores } from './standings';

interface PausePanelHandlers extends PreferenceHandlers {
  onResume(): void;
  onQuit(): void;
  onTheme(id: ThemeId): void;
}

/**
 * Covers the board while the game is paused, so nobody gets extra time to plan. It has the
 * score to read, and the settings at hand.
 */
export class PausePanel {
  readonly element = createElement(`
    <div class="pause-panel">
      <div class="pause-content">
        <div role="status">
          <h2>Paused</h2>
          <p class="pause-reason"></p>
        </div>
        <p class="pause-time">Resumes in <span></span></p>
        <div class="pause-options">
          <label class="select-row">
            <span>Theme</span>
            <select>
              <optgroup label="Dark"></optgroup>
              <optgroup label="Light"></optgroup>
            </select>
          </label>
        </div>
        <div class="pause-actions">
          <button type="button" class="primary-btn">Resume</button>
        </div>
      </div>
    </div>
  `);
  readonly preferences: PreferenceToggles;
  private readonly reason = query(this.element, '.pause-reason');
  private readonly time = query(this.element, '.pause-time');
  private readonly theme = query<HTMLSelectElement>(this.element, 'select');
  private readonly resumeButton = query<HTMLButtonElement>(this.element, '.primary-btn');
  private readonly quitButton: QuitButton;
  private readonly standings = new Standings();
  private hasScores = false;
  private readonly countdown = new Countdown((msLeft) => {
    const seconds = Math.ceil(msLeft / 1000);
    const text = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    query(this.time, 'span').textContent = text;
  });

  constructor(handlers: PausePanelHandlers) {
    const [dark, light] = this.theme.children;
    for (const id of THEME_IDS) {
      (THEMES[id].isLight ? light : dark).append(new Option(THEMES[id].name, id));
    }
    this.theme.addEventListener('change', () => handlers.onTheme(this.theme.value as ThemeId));
    this.preferences = new PreferenceToggles(handlers);
    this.quitButton = new QuitButton(handlers.onQuit);
    const options = query(this.element, '.pause-options');
    options.append(...this.preferences.elements);
    options.before(this.standings.element);
    this.resumeButton.addEventListener('click', handlers.onResume);
    this.resumeButton.after(this.quitButton.element);
    this.hide();
  }

  /** The score is shown to read during a pause. */
  setMatch(match: Match) {
    this.hasScores = hasScores(match);
    this.standings.update(match);
  }

  showEmote(player: Player, emote: Emote) {
    this.standings.showEmote(player, emote);
  }

  setTheme(id: ThemeId) {
    this.theme.value = id;
  }

  update(state: GameState, { pause, you, online, pausesLeft }: HudStatus) {
    if (!pause) {
      this.hide();
      return;
    }
    this.element.hidden = false;
    this.standings.element.hidden = !this.hasScores;
    this.countdown.set(pause.endsAt);
    this.time.hidden = pause.endsAt === null;
    this.resumeButton.hidden = !pause.canResume;
    this.quitButton.setOnline(online);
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
    this.quitButton.reset();
  }
}
