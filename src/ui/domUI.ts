import type { GameUI, HudStatus } from '../app/controller';
import { findLesson } from '../app/lessons';
import type { Course } from '../app/lessons';
import type { LocalUI, LocalView } from '../app/local';
import type { OnlineUI, RoomView } from '../app/online';
import type { GameSettings } from '../app/settings';
import type { LessonView, TutorialUI } from '../app/tutorial';
import type { EngineId } from '../engines/engine';
import type { Emote } from '../game/emotes';
import type { GameState, Player, PowerUp } from '../game/types';
import { isSeriesOn } from '../match/contest';
import type { RoomErrorReason } from '../net/connection';
import { THEMES } from '../theme';
import type { ThemeId } from '../theme';
import type { BoardOptions } from './boardSetting';
import { ConfirmDialog } from './confirmDialog';
import type { Question } from './confirmDialog';
import { createElement } from './dom';
import { EmotePicker } from './emotePicker';
import { GameOverPanel } from './gameOverPanel';
import type { GameOverHandlers, MatchView } from './gameOverPanel';
import { HelpDialog } from './helpDialog';
import { LessonDialog } from './lessonDialog';
import { Hud } from './hud';
import { icon } from './icons/icons';
import { pop } from './motion';
import { OnlinePanel } from './onlinePanel';
import type { OnlinePanelHandlers } from './onlinePanel';
import { applyPageTheme } from './pageTheme';
import { PausePanel } from './pausePanel';
import type { PowerTrayHandlers } from './powerTray';
import { SettingsDialog } from './settingsDialog';
import { SetupPanel } from './setupPanel';
import { TitleScreen } from './titleScreen';
import { Toast } from './toast';
import { TutorialPanel } from './tutorialPanel';
import type { TutorialPanelHandlers } from './tutorialPanel';
import { VoteNotice } from './voteNotice';

/** What starts, ends and scores games is the same on one device and in a room. */
interface UIHandlers extends PowerTrayHandlers, GameOverHandlers {
  /** Changed the order of turns, given as the seats that everyone has now. */
  onOrder(seats: number[]): void;
  /** Something was set for games on this device. */
  onSettings(change: Partial<GameSettings>): void;
  onTheme(id: ThemeId): void;
  /** Chose what runs the rules and AI players. */
  onEngine(id: EngineId): void;
  /** Chose between a plain grid and cubes. */
  onFlat(isFlat: boolean): void;
  /** Chose something, in a menu or elsewhere. */
  onChoice(): void;
  /** The next game is going to be on this board. */
  onBoard(board: BoardOptions): void;
  /** The menus, which show the board only as a background, opened or closed. */
  onMenus(open: boolean): void;
  /** Puts the view of the board back to how it was. */
  onResetView(): void;
  onEmote(emote: Emote): void;
  onMute(muted: boolean): void;
  onPause(): void;
  onResume(): void;
  onUndo(): void;
  onHint(): void;
  /** The player chose to end the game early. */
  onQuit(): void;
  onLearn(course: Course, index: number): void;
  /** The list of lessons was opened. */
  onLessons(): void;
  onLessonDone(title: string): void;
  tutorial: TutorialPanelHandlers;
  online: Omit<OnlinePanelHandlers, keyof GameOverHandlers | 'onOrder' | 'onAsk' | 'onHelp' | 'onSettings'>;
}

/** Buttons that choose something, rather than lead somewhere. Lists and switches do as well. */
const CHOICES = ['.button-group', '.theme-list', '.name-list', '.vote-choices']
  .map((group) => `${group} button`)
  .concat('.shuffle-btn')
  .join();

/** Owns the HTML panels and decides which of them are visible. */
export class DomUI implements GameUI, LocalUI, OnlineUI, TutorialUI {
  private readonly title = new TitleScreen(() => this.showSetup());
  private readonly setup: SetupPanel;
  private readonly online: OnlinePanel;
  private readonly hud: Hud;
  private readonly pause: PausePanel;
  private readonly gameOver: GameOverPanel;
  private readonly tutorial: TutorialPanel;
  private readonly help: HelpDialog;
  private readonly lessons: LessonDialog;
  private readonly voteNotices: readonly [VoteNotice, VoteNotice];
  private readonly emotes: EmotePicker;
  private readonly settings: SettingsDialog;
  private readonly confirm = new ConfirmDialog();
  private readonly toast = new Toast();
  /** In the game on screen, or the last one. */
  private players: readonly Player[] = [];
  /** What the main menu shows. */
  private local: LocalView | null = null;
  /** Of the game or room on screen, or the last one. */
  private view: MatchView | null = null;
  /** Rooms have their own options. */
  private isInRoom = false;
  private readonly resetView = createElement(
    `<button type="button" class="hud-btn reset-view-btn" title="Reset view" aria-label="Reset view" hidden>
      ${icon('view')}
    </button>`,
  );
  private readonly reconnecting = createElement(
    '<div class="connection-notice" role="status"><p>Connection lost. Reconnecting…</p></div>',
  );

  constructor(
    private readonly container: HTMLElement,
    /** One for every seat. */
    generatedNames: readonly string[],
    private readonly handlers: UIHandlers,
  ) {
    const startLesson = (title: string) => this.startLesson(title);
    // These can be open in a room when a vote starts, and cover it.
    const openVote = () => {
      for (const dialog of [this.help, this.settings]) dialog.close();
    };
    this.voteNotices = [new VoteNotice(openVote), new VoteNotice(openVote)];
    const [inHelp, inSettings] = this.voteNotices;
    this.help = new HelpDialog(startLesson, inHelp.element);
    this.lessons = new LessonDialog(startLesson);
    const settingHandlers = { ...handlers, onPreferences: handlers.onSettings };
    this.settings = new SettingsDialog(settingHandlers, inSettings.element);
    const openSettings = () => this.settings.open();
    const playHandlers = {
      ...handlers,
      // Neither can be taken back, so these ask first.
      onEndSeries: () => this.confirmEndSeries(),
      onClearScore: () => this.confirmClearScore(),
      onAsk: (question: Question, onConfirm: () => void) => this.confirm.ask(question, onConfirm),
    };
    this.online = new OnlinePanel({
      ...playHandlers,
      ...handlers.online,
      onHelp: () => this.openHelp(),
      onSettings: openSettings,
    });
    this.setup = new SetupPanel(generatedNames, {
      ...playHandlers,
      onChange: handlers.onSettings,
      onPlayOnline: () => this.openOnline(),
      onHelp: () => this.openHelp(),
      onLessons: () => {
        this.lessons.open();
        handlers.onLessons();
      },
      onSettings: openSettings,
    });
    this.emotes = new EmotePicker(handlers);
    this.hud = new Hud({
      ...handlers,
      onOpenSettings: openSettings,
      onOpenEmotes: () => this.emotes.open(),
    });
    this.pause = new PausePanel(settingHandlers);
    this.gameOver = new GameOverPanel(playHandlers);
    this.tutorial = new TutorialPanel(handlers.tutorial);
    this.resetView.addEventListener('click', handlers.onResetView);
    container.append(
      this.title.element,
      this.setup.element,
      this.online.element,
      this.pause.element,
      this.reconnecting,
      this.hud.element,
      this.resetView,
      this.gameOver.element,
      this.tutorial.element,
      this.emotes.element,
      this.settings.element,
      this.lessons.element,
      this.help.element,
      this.confirm.element,
      this.toast.element,
    );
    this.listenForChoices();
    this.setReconnecting(false);
    this.showSetup();
  }

  /** Opens the list of topics, or the card with this id. */
  private openHelp(card?: string) {
    const isOnline = !this.online.element.hidden;
    const canLearn = !this.setup.element.hidden || (isOnline && !this.isInRoom);
    this.help.open({ card, inRoom: this.isInRoom, canLearn });
  }

  /** Any window it can be started from would cover the lesson. */
  private startLesson(title: string) {
    for (const dialog of [this.help, this.lessons, this.settings]) dialog.close();
    this.setup.closeDialogs();
    const { course, index } = findLesson(title);
    this.handlers.onLearn(course, index);
  }

  /** Ticks off the lessons with these titles. `isNew` is for people who have never looked at them. */
  setLessons(done: ReadonlySet<string>, isNew: boolean) {
    this.lessons.setDone(done);
    this.setup.setLearnGlowing(isNew);
  }

  /** Opens the online menu, with a room code if the page was opened from a link. */
  openOnline(code?: string) {
    this.online.prefill({ name: this.local?.settings.playerNames[0] ?? '', code });
    this.showEntry({ connecting: false, error: null });
  }

  /** Asks for a tap before the main menu, until `skipTitle` is called. */
  showTitle() {
    this.setVisible({ title: true });
    this.title.focus();
  }

  skipTitle() {
    this.title.skip();
  }

  showSetup() {
    this.setVisible({ setup: true });
  }

  showEntry(options: { connecting: boolean; error: RoomErrorReason | null }) {
    this.isInRoom = false;
    for (const notice of this.voteNotices) notice.update(null);
    if (this.local) this.handlers.onBoard(this.local.settings);
    this.online.showEntry(options);
    this.setVisible({ online: true });
  }

  showRoom(room: RoomView) {
    this.updateRoom(room);
    this.online.showRoom(room);
    this.setVisible({ online: true });
  }

  updateRoom(room: RoomView) {
    this.isInRoom = true;
    this.handlers.onBoard(room.lobby);
    const { lobby: match, isHost: canManage } = room;
    const { players: people, startsVote } = match;
    this.updateMatch({ ...room, match, people, canManage, startsVote });
  }

  updateSetup(view: LocalView) {
    this.local = view;
    if (!this.isInRoom) this.handlers.onBoard(view.settings);
    this.setup.update(view);
    for (const { preferences } of [this.settings, this.pause]) {
      preferences.setPreferences(view.settings);
    }
  }

  updateLocalGame({ match, nextGameAt }: LocalView) {
    const base = { people: null, canManage: true, canStart: true, voteEndsAt: null, startsVote: false };
    this.updateMatch({ ...base, match, nextGameAt });
  }

  private updateMatch(view: MatchView) {
    this.view = view;
    const { vote, you } = view.match;
    for (const notice of this.voteNotices) notice.update({ vote, you, voteEndsAt: view.voteEndsAt });
    this.gameOver.setMatch(view);
    this.hud.setMatch(view.match);
    this.pause.setMatch(view.match);
  }

  showGame(state: GameState) {
    // Leaves room for the power-ups below the board.
    this.container.classList.toggle('in-party', state.party !== null);
    this.setVisible({ hud: true });
  }

  showGameOver(winnerName: string) {
    this.gameOver.setResult(winnerName);
    this.setVisible({ hud: true, gameOver: true });
  }

  showLesson(lesson: LessonView) {
    this.tutorial.update(lesson);
    if (lesson.progress === 'done') this.handlers.onLessonDone(lesson.title);
    this.setVisible({ tutorial: true });
    // Leaves room for the power-ups in the panel.
    this.container.classList.toggle('with-power-ups', lesson.powerUps !== null);
  }

  updateHud(state: GameState, status: HudStatus) {
    this.players = state.players;
    this.hud.update(state, status);
    this.pause.update(state, status);
    this.container.classList.toggle('paused', status.pause !== null);
  }

  showEmote(playerId: number, emote: Emote) {
    this.hud.showEmote(playerId, emote);
    // The score can take the place of the list of players on small screens.
    for (const panel of [this.gameOver, this.pause]) panel.showEmote(this.players[playerId], emote);
  }

  showPowerUp(playerId: number, powerUp: PowerUp) {
    this.hud.showPowerUp(playerId, powerUp);
  }

  setReconnecting(reconnecting: boolean) {
    this.reconnecting.hidden = !reconnecting;
  }

  setTheme(id: ThemeId) {
    applyPageTheme(THEMES[id]);
    this.settings.setTheme(id);
    this.pause.setTheme(id);
  }

  /** Shows which engine is in use, and what went wrong if it is not the one that was chosen. */
  setEngine(id: EngineId, problem?: string) {
    this.settings.setEngine(id, problem);
    this.setup.setEngine(id);
    this.online.setEngine(id);
    // The dialog would cover a notice, so it has its own place for this.
    if (problem && !this.settings.isOpen) this.showNotice(problem);
  }

  setFlat(isFlat: boolean) {
    this.settings.preferences.setFlat(isFlat);
    this.pause.preferences.setFlat(isFlat);
  }

  /** Offers to put the view of the board back while it is changed. */
  setViewMoved(isMoved: boolean) {
    this.resetView.hidden = !isMoved;
  }

  showNotice(text: string) {
    this.toast.show(text);
  }

  private listenForChoices() {
    this.container.addEventListener('click', ({ target }) => {
      const button = (target as Element).closest('button');
      if (!button) return;
      // Springs back after the shortest tap as well.
      pop(button, 0.95);
      const { help } = button.dataset;
      if (help) this.openHelp(help);
      if (button.matches(CHOICES)) this.handlers.onChoice();
    });
    this.container.addEventListener('change', ({ target }) => {
      const control = target as Element;
      if (!control.matches('select, [type=checkbox]:not(.sound-toggle *)')) return;
      if (control.matches('select')) pop(control, 0.94);
      this.handlers.onChoice();
    });
    // Without this, buttons on iPhones do not show that they are pressed.
    this.container.addEventListener('touchstart', () => {}, { passive: true });
  }

  private confirmEndSeries() {
    this.confirm.ask(
      {
        title: 'End the series?',
        text: 'Its points stay in the total, but nobody wins the series.',
        action: 'End Series',
      },
      this.handlers.onEndSeries,
    );
  }

  private confirmClearScore() {
    const { match } = (this.setup.element.hidden ? this.view : this.local)!;
    const isGoingOn = isSeriesOn(match);
    const restart = isGoingOn ? ' The series starts again from game 1.' : '';
    this.confirm.ask(
      {
        title: 'Clear the score?',
        text: `Everyone goes back to 0 points and loses their trophies.${restart} This cannot be undone.`,
        action: 'Clear Score',
      },
      this.handlers.onClearScore,
    );
  }

  private setVisible({
    title = false,
    setup = false,
    online = false,
    hud = false,
    gameOver = false,
    tutorial = false,
  }) {
    // A game can start while someone in a room is still reading.
    if (hud || tutorial) this.help.close();
    if (!setup) this.lessons.close();
    // So can the next game of a series, while the host is still deciding.
    if (hud && !gameOver) this.confirm.close();
    this.title.element.hidden = !title;
    this.setup.element.hidden = !setup;
    this.online.element.hidden = !online;
    this.hud.element.hidden = !hud;
    // Lets people talk over the result.
    this.hud.element.classList.toggle('over-result', gameOver);
    if (!hud) {
      this.pause.hide();
      this.emotes.close();
      this.container.classList.remove('in-party', 'paused');
    }
    this.gameOver.element.hidden = !gameOver;
    this.tutorial.element.hidden = !tutorial;
    // The board leaves room for the tutorial instead of the HUD.
    this.container.classList.toggle('in-tutorial', tutorial);
    const inMenus = title || setup || online;
    if (inMenus === this.container.classList.contains('in-menus')) return;
    this.container.classList.toggle('in-menus', inMenus);
    this.handlers.onMenus(inMenus);
  }
}
