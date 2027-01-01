import type { GameUI, HudStatus } from '../app/controller';
import type { GameSettings } from '../app/settings';
import type { GameState } from '../game/types';
import { GameOverPanel } from './gameOverPanel';
import { Hud } from './hud';
import { SetupPanel } from './setupPanel';

interface UIHandlers {
  onStart(settings: GameSettings): void;
  onSettingsChange(settings: GameSettings): void;
  onUndo(): void;
  onNewGame(): void;
}

/** Owns the HTML panels and decides which of them are visible. */
export class DomUI implements GameUI {
  private readonly setup: SetupPanel;
  private readonly hud: Hud;
  private readonly gameOver: GameOverPanel;

  constructor(container: HTMLElement, settings: GameSettings, handlers: UIHandlers) {
    this.setup = new SetupPanel(settings, {
      onStart: handlers.onStart,
      onChange: (changed) => {
        applyPageTheme(changed);
        handlers.onSettingsChange(changed);
      },
    });
    this.hud = new Hud(handlers);
    this.gameOver = new GameOverPanel(handlers.onNewGame);
    container.append(this.setup.element, this.hud.element, this.gameOver.element);
    applyPageTheme(settings);
    this.showSetup();
  }

  showSetup() {
    this.setVisible({ setup: true });
  }

  showGame() {
    this.setVisible({ hud: true });
  }

  showGameOver(winnerName: string) {
    this.gameOver.setWinner(winnerName);
    this.setVisible({ hud: true, gameOver: true });
  }

  updateHud(state: GameState, status: HudStatus) {
    this.hud.update(state, status);
  }

  private setVisible({ setup = false, hud = false, gameOver = false }) {
    this.setup.element.hidden = !setup;
    this.hud.element.hidden = !hud;
    this.gameOver.element.hidden = !gameOver;
  }
}

function applyPageTheme({ amoledMode }: GameSettings) {
  document.documentElement.classList.toggle('amoled', amoledMode);
}
