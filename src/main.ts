import './ui/styles.css';
import './ui/themeStyles.css';
import { GameController } from './app/controller';
import { DemoGame } from './app/demoGame';
import { LocalPlay } from './app/local';
import { OnlinePlay } from './app/online';
import { DEFAULT_SETTINGS, pickOptions } from './app/settings';
import type { GameSettings } from './app/settings';
import { Tutorial } from './app/tutorial';
import { AudioManager } from './audio/manager';
import { currentEngine } from './engines/current';
import { DEFAULT_ENGINE, ENGINE_NAMES, isEngineId } from './engines/engine';
import type { EngineId } from './engines/engine';
import { MAX_PLAYERS } from './game/engine';
import { generateNames } from './game/names';
import { attachBoardInput } from './input/boardInput';
import { PeerTransport } from './net/peerTransport';
import { parseRoomCode } from './net/roomCode';
import { prefersReducedMotion } from './reducedMotion';
import { Renderer } from './render/renderer';
import { DEFAULT_THEME, THEMES, isThemeId } from './theme';
import type { ThemeId } from './theme';
import { DomUI } from './ui/domUI';
import { pop } from './ui/motion';

const THEME_KEY = 'chain-reaction-theme';
const FLAT_KEY = 'chain-reaction-2d';
const SOUND_KEY = 'chain-reaction-sound';
const MUSIC_KEY = 'chain-reaction-music';
const CONFIRM_KEY = 'chain-reaction-confirm';
const ENGINE_KEY = 'chain-reaction-engine';
const LEARN_KEY = 'chain-reaction-learn';
const LESSONS_KEY = 'chain-reaction-lessons';

const settings: GameSettings = {
  ...DEFAULT_SETTINGS,
  playerNames: generateNames(MAX_PLAYERS),
  soundEnabled: load(SOUND_KEY) !== 'false',
  musicEnabled: load(MUSIC_KEY) !== 'false',
  tapToConfirm: load(CONFIRM_KEY) === 'true',
};

/** By their titles. */
const lessonsDone = new Set(loadList(LESSONS_KEY));

const app = document.getElementById('app')!;
const canvasContainer = document.createElement('div');
canvasContainer.id = 'game-canvas';
app.append(canvasContainer);

const renderer = new Renderer(canvasContainer, (isMoved) => ui.setViewMoved(isMoved));
const demo = new DemoGame(renderer, settings);
const audio = new AudioManager();
audio.setHidden(document.hidden);
const ui = new DomUI(app, settings.playerNames, {
  onStart: () => getPlay().start(),
  onOrder: (seats) => getPlay().setOrder(seats),
  onReady: () => getPlay().setReady(),
  onHold: () => getPlay().hold(),
  onEndSeries: () => getPlay().endSeries(),
  onVote: (choice) => online.castVote(choice),
  onApproveVote: () => online.approveVote(),
  onCancelVote: () => online.cancelVote(),
  onClearScore: () => getPlay().clearScore(),
  onSettings: (change) => {
    local.change(change);
    if (change.soundEnabled !== undefined) save(SOUND_KEY, String(change.soundEnabled));
    if (change.musicEnabled !== undefined) save(MUSIC_KEY, String(change.musicEnabled));
    if (change.tapToConfirm !== undefined) save(CONFIRM_KEY, String(change.tapToConfirm));
  },
  onTheme: (id) => {
    setTheme(id);
    save(THEME_KEY, id);
  },
  onFlat: (isFlat) => {
    setFlat(isFlat);
    save(FLAT_KEY, String(isFlat));
  },
  onEngine: async (id) => {
    if (await useEngine(id)) save(ENGINE_KEY, id);
  },
  onChoice: () => audio.playClick(),
  onBoard: (board) => {
    if (demo.setBoard(board)) pop(canvasContainer);
  },
  onMenus: (open) => {
    renderer.setBackdrop(open);
    audio.setPlaying(!open);
    if (open && !prefersReducedMotion()) demo.start();
    else demo.stop();
  },
  onResetView: () => renderer.resetView(),
  onEmote: (emote) => controller.sendEmote(emote),
  onMute: (muted) => controller.setOthersMuted(muted),
  onPause: () => controller.setPaused(true),
  onResume: () => controller.setPaused(false),
  onUndo: () => controller.undo(),
  onHint: () => controller.askForHint(),
  onPickPowerUp: (powerUp) => controller.pickPowerUp(powerUp),
  onAimPowerUp: (powerUp) => controller.aimPowerUp(powerUp),
  onCancelPowerUp: () => controller.cancelPowerUp(),
  onConfirmPowerUp: () => controller.confirmPowerUp(),
  onQuit: () => {
    if (online.isInRoom) leaveRoom();
    else local.returnToMenu();
  },
  onContinue: () => {
    if (online.isInRoom) online.returnToRoom();
    else local.returnToMenu();
  },
  onLearn: (course, index) => tutorial.start(course, index),
  onLessons: () => {
    save(LEARN_KEY, 'true');
    ui.setLessons(lessonsDone, false);
  },
  onLessonDone: (title) => {
    if (lessonsDone.has(title)) return;
    lessonsDone.add(title);
    save(LESSONS_KEY, JSON.stringify([...lessonsDone]));
    ui.setLessons(lessonsDone, false);
  },
  tutorial: {
    onNext: () => tutorial.next(),
    onRetry: () => tutorial.retry(),
    onExit: () => tutorial.exit(),
    onPickPowerUp: (powerUp) => tutorial.pickPowerUp(powerUp),
    onAimPowerUp: (powerUp) => tutorial.aimPowerUp(powerUp),
    onCancelPowerUp: () => tutorial.cancelPowerUp(),
    onConfirmPowerUp: () => tutorial.confirmPowerUp(),
  },
  online: {
    onCreate: (name) => {
      void online.create(rememberName(name), pickOptions(local.settings)).then(() => {
        if (online.roomCode) rememberRoom(online.roomCode);
      });
    },
    onJoin: (code, name) => {
      rememberRoom(code);
      void online.join(code, rememberName(name));
    },
    onOptions: (options) => {
      online.setOptions(options);
      // So that the other menu has the same choices, except that other people play there.
      local.change({ ...options, aiCount: local.settings.aiCount });
    },
    onCoHost: (index) => online.setCoHost(index),
    onHandOver: (index) => online.handOver(index),
    onNewVote: () => online.openVote(),
    onLeave: () => leaveRoom(),
    onBack: () => ui.showSetup(),
  },
});
ui.setLessons(lessonsDone, load(LEARN_KEY) === null && lessonsDone.size === 0);
const savedTheme = load(THEME_KEY);
setTheme(isThemeId(savedTheme) ? savedTheme : DEFAULT_THEME);
setFlat(load(FLAT_KEY) === 'true');
currentEngine.onFailure = () => ui.setEngine('typescript', 'The engine stopped working, so TypeScript took over.');
const savedEngine = load(ENGINE_KEY);
void useEngine(isEngineId(savedEngine) ? savedEngine : DEFAULT_ENGINE);
const controller = new GameController(renderer, ui, audio, settings);
const local = new LocalPlay(controller, ui, settings);
const tutorial = new Tutorial(renderer, ui, audio);
const online = new OnlinePlay(new PeerTransport(), controller, ui, getTabToken);

attachBoardInput(canvasContainer, {
  pickCell: (x, y) => renderer.pickCell(x, y),
  onTap: (position) => (tutorial.isActive ? tutorial : controller).tapCell(position),
  onHover: (position) => (tutorial.isActive ? tutorial : controller).hoverCell(position),
  onRotate: (dx, dy) => renderer.rotateView(dx, dy),
  onPan: (dx, dy) => renderer.panView(dx, dy),
  onZoom: (factor, x, y) => renderer.zoomView(factor, x, y),
});

document.addEventListener('visibilitychange', () => {
  controller.setHidden(document.hidden);
  local.setHidden(document.hidden);
  demo.setHidden(document.hidden);
  audio.setHidden(document.hidden);
});

/** Whatever runs the games right now. */
function getPlay() {
  return online.isInRoom ? online : local;
}

function setTheme(id: ThemeId) {
  renderer.setTheme(THEMES[id]);
  ui.setTheme(id);
}

/** Whether to show a plain grid instead of cubes. */
function setFlat(isFlat: boolean) {
  renderer.setFlat(isFlat);
  ui.setFlat(isFlat);
}

/**
 * Switches what runs the rules and AI players, even in the middle of a game. Resolves with whether
 * it is in use. If not, it could not be loaded, or another one was chosen in the meantime.
 */
async function useEngine(id: EngineId): Promise<boolean> {
  try {
    const isInUse = await currentEngine.select(id);
    if (isInUse) {
      const isTooSlow = id === 'typescript' && local.settings.difficulty === 'grandmaster';
      ui.setEngine(id, isTooSlow ? 'Grandmasters need WASM. Until then, they play like Very hard.' : undefined);
    }
    return isInUse;
  } catch (error) {
    console.error(error);
    const name = ENGINE_NAMES[currentEngine.id];
    ui.setEngine(currentEngine.id, `${ENGINE_NAMES[id]} could not be loaded, so this is still ${name}.`);
    return false;
  }
}

/** Browsers can be set to refuse storage. Then choices last until the page is closed. */
function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Nothing to do.
  }
}

function load(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** A saved list of texts. Anything else counts as empty. */
function loadList(key: string): string[] {
  try {
    const list: unknown = JSON.parse(load(key) ?? '[]');
    return Array.isArray(list) ? list.filter((item) => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Whoever plays online from here goes by the same name in the first seat on this device.
 * Returns that name, which stays as it was if the new one is blank.
 */
function rememberName(typed: string): string {
  const [current, ...others] = local.settings.playerNames;
  const name = typed.trim() || current;
  local.change({ playerNames: [name, ...others] });
  return name;
}

/** Keeps the code in the address, so that reloading the page can return to the game. */
function rememberRoom(code: string) {
  history.replaceState(null, '', `#room=${code}`);
}

function leaveRoom() {
  online.leave();
  history.replaceState(null, '', location.pathname + location.search);
  ui.showEntry({ connecting: false, error: null });
}

function openRoomFromLink() {
  const code = location.hash.startsWith('#room=') && parseRoomCode(location.hash);
  if (!code || online.isInRoom) return;
  tutorial.stop();
  local.stop();
  ui.openOnline(code);
}
// Without music, there is nothing to wait for. A link to a room goes straight there instead.
if (settings.musicEnabled) {
  ui.showTitle();
  void audio.allowed.then(() => ui.skipTitle());
}
openRoomFromLink();
window.addEventListener('hashchange', openRoomFromLink);

/** A secret that survives reloading, but is not shared with other tabs. */
function getTabToken(): string {
  const key = 'chain-reaction-token';
  let token = sessionStorage.getItem(key);
  if (!token) {
    token = Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(36)).join('');
    sessionStorage.setItem(key, token);
  }
  return token;
}
