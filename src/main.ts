import './ui/styles.css';
import { GameController } from './app/controller';
import { DemoGame } from './app/demoGame';
import { OnlinePlay } from './app/online';
import { DEFAULT_SETTINGS } from './app/settings';
import type { GameSettings } from './app/settings';
import { Tutorial } from './app/tutorial';
import { AudioManager } from './audio/manager';
import { MAX_PLAYERS } from './game/engine';
import { generateNames } from './game/names';
import { attachBoardInput } from './input/boardInput';
import { PeerTransport } from './net/peerTransport';
import { pickOptions } from './net/protocol';
import { parseRoomCode } from './net/roomCode';
import { prefersReducedMotion } from './reducedMotion';
import { Renderer } from './render/renderer';
import { DEFAULT_THEME, THEMES, isThemeId } from './theme';
import type { ThemeId } from './theme';
import { DomUI } from './ui/domUI';

const THEME_KEY = 'chain-reaction-theme';
const FLAT_KEY = 'chain-reaction-2d';

let settings: GameSettings = { ...DEFAULT_SETTINGS, playerNames: generateNames(MAX_PLAYERS) };

const app = document.getElementById('app')!;
const canvasContainer = document.createElement('div');
canvasContainer.id = 'game-canvas';
app.append(canvasContainer);

const renderer = new Renderer(canvasContainer, (isMoved) => ui.setViewMoved(isMoved));
const demo = new DemoGame(renderer);
const ui = new DomUI(app, settings, {
  onStart: (chosen) => controller.startGame(chosen),
  onSettingsChange: (changed) => {
    settings = changed;
    controller.applySettings(changed);
  },
  onTheme: (id) => {
    setTheme(id);
    save(THEME_KEY, id);
  },
  onFlat: (isFlat) => {
    setFlat(isFlat);
    save(FLAT_KEY, String(isFlat));
  },
  onMenus: (open) => {
    renderer.setBackdrop(open);
    if (open && !prefersReducedMotion()) demo.start();
    else demo.stop();
  },
  onResetView: () => renderer.resetView(),
  onEmote: (emote) => controller.sendEmote(emote),
  onMute: (muted) => controller.setOthersMuted(muted),
  onPause: () => controller.setPaused(true),
  onResume: () => controller.setPaused(false),
  onUndo: () => controller.undo(),
  onPickPowerUp: (powerUp) => controller.pickPowerUp(powerUp),
  onAimPowerUp: (powerUp) => controller.aimPowerUp(powerUp),
  onCancelPowerUp: () => controller.cancelPowerUp(),
  onConfirmPowerUp: () => controller.confirmPowerUp(),
  onQuit: () => {
    if (online.isInRoom) leaveRoom();
    else controller.openSetup();
  },
  onContinue: () => {
    if (online.isInRoom) online.returnToRoom();
    else controller.openSetup();
  },
  onLearn: (course) => tutorial.start(course),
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
      // The choices that are likely to be meant for the room as well.
      const { mode, hidePowerUps, zones, hasSpecialCells, difficulty } = settings;
      const chosen = { mode, hidePowerUps, zones, hasSpecialCells, difficulty };
      const series = { gameCount: 1, surprise: 'none' as const, scoring: 'points' as const };
      const options = pickOptions({ ...DEFAULT_SETTINGS, ...chosen, ...series });
      void online.create(name, options).then(() => {
        if (online.roomCode) rememberRoom(online.roomCode);
      });
    },
    onJoin: (code, name) => {
      rememberRoom(code);
      void online.join(code, name);
    },
    onOptions: (options) => online.setOptions(options),
    onCoHost: (index) => online.setCoHost(index),
    onHandOver: (index) => online.handOver(index),
    onStart: () => online.start(),
    onReady: () => online.setReady(),
    onHold: () => online.hold(),
    onEndSeries: () => online.endSeries(),
    onClearScore: () => online.clearScore(),
    onLeave: () => leaveRoom(),
    onBack: () => ui.showSetup(),
  },
});
const savedTheme = load(THEME_KEY);
setTheme(isThemeId(savedTheme) ? savedTheme : DEFAULT_THEME);
setFlat(load(FLAT_KEY) === 'true');
const audio = new AudioManager();
const controller = new GameController(renderer, ui, audio, settings);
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
  demo.setHidden(document.hidden);
});

function setTheme(id: ThemeId) {
  renderer.setTheme(THEMES[id]);
  ui.setTheme(id);
}

/** Whether to show a plain grid instead of cubes. */
function setFlat(isFlat: boolean) {
  renderer.setFlat(isFlat);
  ui.setFlat(isFlat);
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
  ui.openOnline(settings.playerNames[0], code);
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
