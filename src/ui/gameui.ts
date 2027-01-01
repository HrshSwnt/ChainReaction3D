import type { GameState, Player } from '../game/types';
import { PLAYER_COLORS } from '../game/types';

export interface UIOptions {
  boardSize: number;
  playerCount: number;
  aiCount: number;
  amoledMode: boolean;
  tapToConfirm: boolean;
  soundEnabled: boolean;
}

export class GameUI {
  private container: HTMLElement;
  private setupPanel: HTMLElement;
  private hudPanel: HTMLElement;
  private gameOverPanel: HTMLElement;
  private onGameStart: (options: UIOptions) => void;
  private onUndo: () => void;
  private onNewGame: () => void;
  private onToggleAmoled: (enabled: boolean) => void;
  private onToggleSound: (enabled: boolean) => void;
  private onToggleTapToConfirm: (enabled: boolean) => void;
  private state: GameState | null = null;

  constructor(
    container: HTMLElement,
    callbacks: {
      onGameStart: (options: UIOptions) => void;
      onUndo: () => void;
      onNewGame: () => void;
      onToggleAmoled: (enabled: boolean) => void;
      onToggleSound: (enabled: boolean) => void;
      onToggleTapToConfirm: (enabled: boolean) => void;
    }
  ) {
    this.container = container;
    this.onGameStart = callbacks.onGameStart;
    this.onUndo = callbacks.onUndo;
    this.onNewGame = callbacks.onNewGame;
    this.onToggleAmoled = callbacks.onToggleAmoled;
    this.onToggleSound = callbacks.onToggleSound;
    this.onToggleTapToConfirm = callbacks.onToggleTapToConfirm;

    this.setupPanel = this.createSetupPanel();
    this.hudPanel = this.createHUDPanel();
    this.gameOverPanel = this.createGameOverPanel();

    this.container.appendChild(this.setupPanel);
    this.container.appendChild(this.hudPanel);
    this.container.appendChild(this.gameOverPanel);

    this.hudPanel.style.display = 'none';
    this.gameOverPanel.style.display = 'none';
  }

  private createSetupPanel(): HTMLElement {
    const panel = document.createElement('div');
    panel.className = 'setup-panel';
    panel.innerHTML = `
      <div class="setup-content">
        <h1>Chain Reaction 3D</h1>
        <p class="subtitle">A sleek 3D board game</p>

        <div class="setting-group">
          <label>Board Size</label>
          <div class="button-group" id="board-size-group">
            <button class="size-btn" data-size="5">5×5</button>
            <button class="size-btn active" data-size="7">7×7</button>
            <button class="size-btn" data-size="9">9×9</button>
            <button class="size-btn" data-size="11">11×11</button>
          </div>
        </div>

        <div class="setting-group">
          <label>Total Players</label>
          <div class="button-group" id="player-count-group">
            <button class="count-btn" data-count="2">2</button>
            <button class="count-btn active" data-count="3">3</button>
            <button class="count-btn" data-count="4">4</button>
            <button class="count-btn" data-count="5">5</button>
            <button class="count-btn" data-count="6">6</button>
          </div>
        </div>

        <div class="setting-group">
          <label>AI Players</label>
          <div class="button-group" id="ai-count-group">
            <button class="ai-btn active" data-ai="0">0</button>
            <button class="ai-btn" data-ai="1">1</button>
            <button class="ai-btn" data-ai="2">2</button>
            <button class="ai-btn" data-ai="3">3</button>
            <button class="ai-btn" data-ai="4">4</button>
            <button class="ai-btn" data-ai="5">5</button>
            <button class="ai-btn" data-ai="6">6</button>
          </div>
        </div>

        <div class="setting-group">
          <div class="toggle-row">
            <span class="toggle-text">AMOLED Black Mode</span>
            <label class="toggle-label">
              <input type="checkbox" id="amoled-toggle" />
              <span class="toggle-slider"></span>
            </label>
          </div>
        </div>

        <div class="setting-group">
          <div class="toggle-row">
            <span class="toggle-text">Tap to Confirm (Accessibility)</span>
            <label class="toggle-label">
              <input type="checkbox" id="tap-confirm-toggle" />
              <span class="toggle-slider"></span>
            </label>
          </div>
        </div>

        <div class="setting-group">
          <div class="toggle-row">
            <span class="toggle-text">Sound Effects</span>
            <label class="toggle-label">
              <input type="checkbox" id="sound-toggle" checked />
              <span class="toggle-slider"></span>
            </label>
          </div>
        </div>

        <button class="start-btn" id="start-btn">Start Game</button>
      </div>
    `;

    // Board size buttons
    const sizeButtons = panel.querySelectorAll('.size-btn');
    sizeButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        sizeButtons.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    // Player count buttons
    const countButtons = panel.querySelectorAll<HTMLButtonElement>('.count-btn');
    const aiButtons = panel.querySelectorAll<HTMLButtonElement>('.ai-btn');
    countButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        countButtons.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const count = parseInt(btn.dataset.count || '2');
        // Limit AI count to playerCount (allow all-AI games)
        aiButtons.forEach(aiBtn => {
          const ai = parseInt(aiBtn.dataset.ai || '0');
          aiBtn.disabled = ai > count;
          if (ai > count && aiBtn.classList.contains('active')) {
            aiBtn.classList.remove('active');
            (aiButtons[0] as HTMLButtonElement).classList.add('active');
          }
        });
      });
    });

    // AI count buttons
    aiButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        aiButtons.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    // Start button
    const startBtn = panel.querySelector('#start-btn') as HTMLButtonElement;
    startBtn.addEventListener('click', () => {
      const size = parseInt(panel.querySelector('.size-btn.active')?.getAttribute('data-size') || '7');
      const playerCount = parseInt(panel.querySelector('.count-btn.active')?.getAttribute('data-count') || '2');
      const aiCount = parseInt(panel.querySelector('.ai-btn.active')?.getAttribute('data-ai') || '0');
      const amoled = (panel.querySelector('#amoled-toggle') as HTMLInputElement).checked;
      const tapConfirm = (panel.querySelector('#tap-confirm-toggle') as HTMLInputElement).checked;
      const sound = (panel.querySelector('#sound-toggle') as HTMLInputElement).checked;

      this.onGameStart({
        boardSize: size,
        playerCount,
        aiCount,
        amoledMode: amoled,
        tapToConfirm: tapConfirm,
        soundEnabled: sound,
      });
    });

    return panel;
  }

  private createHUDPanel(): HTMLElement {
    const panel = document.createElement('div');
    panel.className = 'hud-panel';
    panel.innerHTML = `
      <div class="hud-top">
        <div class="current-player" id="current-player">
          <span class="player-indicator"></span>
          <span class="player-name">Player 1</span>
        </div>
        <div class="ai-thinking" id="ai-thinking" style="display: none;">
          <span class="thinking-dot"></span>
          <span class="thinking-dot"></span>
          <span class="thinking-dot"></span>
        </div>
        <div class="hud-controls">
          <button class="hud-btn" id="undo-btn" title="Undo last move">↶ Undo</button>
          <button class="hud-btn" id="new-game-btn" title="New game">⟳ New</button>
        </div>
      </div>
      <div class="hud-players" id="hud-players"></div>
    `;

    panel.querySelector('#undo-btn')?.addEventListener('click', this.onUndo);
    panel.querySelector('#new-game-btn')?.addEventListener('click', this.onNewGame);

    return panel;
  }

  private createGameOverPanel(): HTMLElement {
    const panel = document.createElement('div');
    panel.className = 'gameover-panel';
    panel.innerHTML = `
      <div class="gameover-content">
        <h2 id="winner-text">Player 1 Wins!</h2>
        <button class="play-again-btn" id="play-again-btn">Play Again</button>
      </div>
    `;

    panel.querySelector('#play-again-btn')?.addEventListener('click', this.onNewGame);

    return panel;
  }

  showSetup() {
    this.setupPanel.style.display = 'flex';
    this.hudPanel.style.display = 'none';
    this.gameOverPanel.style.display = 'none';
  }

  showGame() {
    this.setupPanel.style.display = 'none';
    this.hudPanel.style.display = 'block';
    this.gameOverPanel.style.display = 'none';
  }

  showGameOver(winnerId: number | null) {
    const winnerText = this.gameOverPanel.querySelector('#winner-text');
    if (winnerText) {
      if (winnerId === null) {
        winnerText.textContent = "It's a Draw!";
      } else {
        const winnerName = this.state?.players[winnerId]?.name || 'Unknown';
        winnerText.textContent = `${winnerName} Wins!`;
      }
    }
    this.gameOverPanel.style.display = 'flex';
  }

  update(state: GameState) {
    this.state = state;

    // Update current player indicator
    const currentPlayer = state.players[state.currentPlayerIndex];
    const playerIndicator = this.hudPanel.querySelector('.player-indicator') as HTMLElement;
    const playerName = this.hudPanel.querySelector('.player-name') as HTMLElement;

    if (playerIndicator && currentPlayer) {
      const colorInfo = PLAYER_COLORS[currentPlayer.color];
      playerIndicator.style.backgroundColor = colorInfo.hex;
      playerIndicator.style.boxShadow = `0 0 10px ${colorInfo.hex}`;
    }

    if (playerName && currentPlayer) {
      playerName.textContent = currentPlayer.name + (currentPlayer.isAI ? ' (AI)' : '');
    }

    // Update player list
    const playersList = this.hudPanel.querySelector('#hud-players');
    if (playersList) {
      playersList.innerHTML = state.players.map((player, index) => {
        const colorInfo = PLAYER_COLORS[player.color];
        const isActive = index === state.currentPlayerIndex;
        const isEliminated = !this.isPlayerActive(state, player.id);
        return `
          <div class="player-item ${isActive ? 'active' : ''} ${isEliminated ? 'eliminated' : ''}">
            <span class="player-dot" style="background: ${colorInfo.hex}; box-shadow: 0 0 8px ${colorInfo.hex}"></span>
            <span class="player-item-name">${player.name}</span>
          </div>
        `;
      }).join('');
    }
  }

  private isPlayerActive(state: GameState, playerId: number): boolean {
    for (let y = 0; y < state.board.size; y++) {
      for (let x = 0; x < state.board.size; x++) {
        const cell = state.board.cells[y][x];
        if (cell && cell.owner === playerId) {
          return true;
        }
      }
    }
    return false;
  }

  hideGameOver() {
    this.gameOverPanel.style.display = 'none';
  }

  showAIThinking(show: boolean) {
    const aiThinking = this.hudPanel.querySelector('#ai-thinking') as HTMLElement;
    if (aiThinking) {
      aiThinking.style.display = show ? 'flex' : 'none';
    }
  }
}