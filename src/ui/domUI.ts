import type { GameUI, HudStatus } from '../app/controller';
import type { OnlineUI, RoomView } from '../app/online';
import type { Course } from '../app/lessons';
import type { GameSettings } from '../app/settings';
import type { LessonView, TutorialUI } from '../app/tutorial';
import type { Emote } from '../game/emotes';
import type { GameState, PowerUp } from '../game/types';
import type { RoomErrorReason } from '../net/connection';
import { THEMES } from '../theme';
import type { ThemeId } from '../theme';
import { ConfirmDialog } from './confirmDialog';
import { createElement } from './dom';
import { EmotePicker } from './emotePicker';
import { GameOverPanel } from './gameOverPanel';
import type { GameOverHandlers } from './gameOverPanel';
import { HelpDialog } from './helpDialog';
import { Hud } from './hud';
import { OnlinePanel } from './onlinePanel';
import type { OnlinePanelHandlers } from './onlinePanel';
import { applyPageTheme } from './pageTheme';
import { PausePanel } from './pausePanel';
import type { PowerTrayHandlers } from './powerTray';
import { SetupPanel } from './setupPanel';
import { isSeriesOn } from './standings';
import { ThemePicker } from './themePicker';
import { Toast } from './toast';
import { TutorialPanel } from './tutorialPanel';
import type { TutorialPanelHandlers } from './tutorialPanel';

interface UIHandlers extends PowerTrayHandlers {
  onStart(settings: GameSettings): void;
  onSettingsChange(settings: GameSettings): void;
  onTheme(id: ThemeId): void;
  /** Chose between a plain grid and cubes. */
  onFlat(isFlat: boolean): void;
  /** The menus, which show the board only as a background, opened or closed. */
  onMenus(open: boolean): void;
  /** Puts the view of the board back to how it was. */
  onResetView(): void;
  onEmote(emote: Emote): void;
  onMute(muted: boolean): void;
  onPause(): void;
  onResume(): void;
  onUndo(): void;
  /** The player chose to end the game early. */
  onQuit(): void;
  /** The player is done looking at the result. */
  onContinue(): void;
  onLearn(course: Course): void;
  tutorial: TutorialPanelHandlers;
  online: OnlinePanelHandlers & Pick<GameOverHandlers, 'onReady' | 'onHold'>;
}

/** Owns the HTML panels and decides which of them are visible. */
export class DomUI implements GameUI, OnlineUI, TutorialUI {
  private readonly setup: SetupPanel;
  private readonly online: OnlinePanel;
  private readonly hud: Hud;
  private readonly pause: PausePanel;
  private readonly gameOver: GameOverPanel;
  private readonly tutorial: TutorialPanel;
  private readonly help: HelpDialog;
  private readonly emotes: EmotePicker;
  private readonly themes: ThemePicker;
  private readonly confirm = new ConfirmDialog();
  private readonly toast = new Toast();
  private room: RoomView | null = null;
  private readonly resetView = createElement(
    '<button type="button" class="hud-btn reset-view-btn" title="Reset view" aria-label="Reset view" hidden>🧭</button>',
  );
  private readonly reconnecting = createElement(
    '<div class="connection-notice" role="status"><p>Connection lost. Reconnecting…</p></div>',
  );

  constructor(
    private readonly container: HTMLElement,
    settings: GameSettings,
    private readonly handlers: UIHandlers,
  ) {
    this.help = new HelpDialog(handlers.onLearn);
    this.themes = new ThemePicker(handlers.onTheme, handlers.onFlat);
    const onOpenThemes = () => this.themes.open();
    // Neither can be taken back, so these ask first.
    const online = {
      ...handlers.online,
      onEndSeries: () => this.confirmEndSeries(),
      onClearScore: () => this.confirmClearScore(),
    };
    this.online = new OnlinePanel(
      online,
      () => this.help.open({ inRoom: true }),
      onOpenThemes,
    );
    this.setup = new SetupPanel(settings, {
      onStart: handlers.onStart,
      onHelp: () => this.help.open({ inRoom: false }),
      onOpenThemes,
      onFlat: handlers.onFlat,
      onPlayOnline: ({ playerNames }) => this.openOnline(playerNames[0]),
      onChange: handlers.onSettingsChange,
    });
    this.emotes = new EmotePicker(handlers);
    this.hud = new Hud({ ...handlers, onOpenThemes, onOpenEmotes: () => this.emotes.open() });
    this.pause = new PausePanel(handlers.onResume);
    this.gameOver = new GameOverPanel({ ...online, onContinue: handlers.onContinue });
    this.tutorial = new TutorialPanel(handlers.tutorial);
    this.resetView.addEventListener('click', handlers.onResetView);
    container.append(
      this.setup.element,
      this.online.element,
      this.pause.element,
      this.reconnecting,
      this.hud.element,
      this.resetView,
      this.gameOver.element,
      this.tutorial.element,
      this.help.element,
      this.emotes.element,
      this.themes.element,
      this.confirm.element,
      this.toast.element,
    );
    this.setReconnecting(false);
    this.showSetup();
  }

  /** Opens the online menu, with a room code if the page was opened from a link. */
  openOnline(name: string, code?: string) {
    this.online.prefill({ name, code });
    this.showEntry({ connecting: false, error: null });
  }

  showSetup() {
    this.setVisible({ setup: true });
  }

  showEntry(options: { connecting: boolean; error: RoomErrorReason | null }) {
    this.online.showEntry(options);
    this.setVisible({ online: true });
  }

  showRoom(room: RoomView) {
    this.updateRoom(room);
    this.online.showRoom(room);
    this.setVisible({ online: true });
  }

  updateRoom(room: RoomView) {
    this.room = room;
    this.gameOver.setRoom(room);
    this.hud.setSeries(room.lobby);
    this.pause.setRoom(room.lobby);
  }

  showGame() {
    this.setVisible({ hud: true });
  }

  showGameOver(winnerName: string, online: boolean) {
    this.gameOver.setResult(winnerName, online);
    this.setVisible({ hud: true, gameOver: true });
  }

  showLesson(lesson: LessonView) {
    this.tutorial.update(lesson);
    this.setVisible({ tutorial: true });
    // Leaves room for the power-ups in the panel.
    this.container.classList.toggle('with-power-ups', lesson.powerUps !== null);
  }

  updateHud(state: GameState, status: HudStatus) {
    this.hud.update(state, status);
    this.pause.update(state, status);
    // Leaves room for the power-ups below the board.
    this.container.classList.toggle('in-party', state.party !== null);
  }

  showEmote(playerId: number, emote: Emote) {
    this.hud.showEmote(playerId, emote);
  }

  showPowerUp(playerId: number, powerUp: PowerUp) {
    this.hud.showPowerUp(playerId, powerUp);
  }

  setReconnecting(reconnecting: boolean) {
    this.reconnecting.hidden = !reconnecting;
  }

  setTheme(id: ThemeId) {
    applyPageTheme(THEMES[id]);
    this.setup.setThemeName(THEMES[id].name);
    this.themes.setSelected(id);
  }

  setFlat(isFlat: boolean) {
    this.setup.setFlat(isFlat);
    this.themes.setFlat(isFlat);
  }

  /** Offers to put the view of the board back while it is changed. */
  setViewMoved(isMoved: boolean) {
    this.resetView.hidden = !isMoved;
  }

  showNotice(text: string) {
    this.toast.show(text);
  }

  private confirmEndSeries() {
    this.confirm.ask(
      {
        title: 'End the series?',
        text: 'Its points stay in the room score, but nobody wins the series.',
        action: 'End Series',
      },
      this.handlers.online.onEndSeries,
    );
  }

  private confirmClearScore() {
    const isGoingOn = this.room !== null && isSeriesOn(this.room.lobby);
    const restart = isGoingOn ? ' The series starts again from game 1.' : '';
    this.confirm.ask(
      {
        title: 'Clear the score?',
        text: `Everyone goes back to 0 points and loses their trophies.${restart} This cannot be undone.`,
        action: 'Clear Score',
      },
      this.handlers.online.onClearScore,
    );
  }

  private setVisible({
    setup = false,
    online = false,
    hud = false,
    gameOver = false,
    tutorial = false,
  }) {
    // A game can start while someone in a room is still reading.
    if (hud || tutorial) this.help.close();
    // So can the next game of a series, while the host is still deciding.
    if (hud && !gameOver) this.confirm.close();
    this.setup.element.hidden = !setup;
    this.online.element.hidden = !online;
    this.hud.element.hidden = !hud;
    // Lets people talk over the result.
    this.hud.element.classList.toggle('over-result', gameOver);
    if (!hud) {
      this.pause.hide();
      this.emotes.close();
      this.container.classList.remove('in-party');
    }
    this.gameOver.element.hidden = !gameOver;
    this.tutorial.element.hidden = !tutorial;
    // The board leaves room for the tutorial instead of the HUD.
    this.container.classList.toggle('in-tutorial', tutorial);
    const inMenus = setup || online;
    if (inMenus === this.container.classList.contains('in-menus')) return;
    this.container.classList.toggle('in-menus', inMenus);
    this.handlers.onMenus(inMenus);
  }
}
