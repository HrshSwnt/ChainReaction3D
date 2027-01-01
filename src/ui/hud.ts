import type { HudStatus } from '../app/controller';
import { getCurrentPlayer, isAlive } from '../game/engine';
import type { GameState } from '../game/types';
import { PLAYER_COLORS } from '../theme';
import { createElement, query } from './dom';

interface HudHandlers {
  onUndo(): void;
  onNewGame(): void;
}

/** In-game overlay: whose turn it is, who is still in, and the controls. */
export class Hud {
  readonly element: HTMLElement;
  private readonly currentPlayer: HTMLElement;
  private readonly currentName: HTMLElement;
  private readonly thinking: HTMLElement;
  private readonly undoButton: HTMLButtonElement;
  private readonly players: HTMLElement;

  constructor(handlers: HudHandlers) {
    this.element = createElement(`
      <div class="hud-panel">
        <div class="hud-top">
          <div class="current-player">
            <span class="player-dot"></span>
            <span class="current-name" aria-live="polite"></span>
            <span class="ai-thinking" role="img" aria-label="Thinking">
              <span class="thinking-dot"></span>
              <span class="thinking-dot"></span>
              <span class="thinking-dot"></span>
            </span>
          </div>
          <div class="hud-controls">
            <button type="button" class="hud-btn undo-btn" title="Undo your last move">↶ Undo</button>
            <button type="button" class="hud-btn new-game-btn" title="New game">⟳ New</button>
          </div>
        </div>
        <div class="hud-players"></div>
      </div>
    `);
    this.currentPlayer = query(this.element, '.current-player');
    this.currentName = query(this.element, '.current-name');
    this.thinking = query(this.element, '.ai-thinking');
    this.undoButton = query<HTMLButtonElement>(this.element, '.undo-btn');
    this.players = query(this.element, '.hud-players');

    this.undoButton.addEventListener('click', handlers.onUndo);
    query(this.element, '.new-game-btn').addEventListener('click', handlers.onNewGame);
  }

  update(state: GameState, { aiThinking, canUndo }: HudStatus) {
    const current = getCurrentPlayer(state);
    this.currentPlayer.style.setProperty('--player-color', PLAYER_COLORS[current.id].hex);
    this.currentName.textContent = current.name;
    this.thinking.hidden = !aiThinking;
    this.undoButton.disabled = !canUndo;

    this.players.replaceChildren(
      ...state.players.map((player) => {
        const item = createElement(`
          <div class="player-item">
            <span class="player-dot"></span>
            <span>${player.name}</span>
          </div>
        `);
        item.style.setProperty('--player-color', PLAYER_COLORS[player.id].hex);
        item.classList.toggle('active', player.id === current.id);
        item.classList.toggle('eliminated', !isAlive(state, player.id));
        return item;
      }),
    );
  }
}
