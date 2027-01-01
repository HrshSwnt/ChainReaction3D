import './ui/styles.css';
import { GameController } from './app/controller';
import { DEFAULT_SETTINGS } from './app/settings';
import { AudioManager } from './audio/manager';
import { MAX_PLAYERS } from './game/engine';
import { generateNames } from './game/names';
import { attachBoardInput } from './input/boardInput';
import { Renderer } from './render/renderer';
import { DomUI } from './ui/domUI';

const settings = { ...DEFAULT_SETTINGS, playerNames: generateNames(MAX_PLAYERS) };

const app = document.getElementById('app')!;
const canvasContainer = document.createElement('div');
canvasContainer.id = 'game-canvas';
app.append(canvasContainer);

const renderer = new Renderer(canvasContainer);
const ui = new DomUI(app, settings, {
  onStart: (chosen) => controller.startGame(chosen),
  onSettingsChange: (changed) => controller.applySettings(changed),
  onUndo: () => controller.undo(),
  onNewGame: () => controller.openSetup(),
});
const controller = new GameController(renderer, ui, new AudioManager(), settings);

attachBoardInput(canvasContainer, {
  pickCell: (x, y) => renderer.pickCell(x, y),
  onTap: (position) => controller.tapCell(position),
  onHover: (position) => controller.hoverCell(position),
});
