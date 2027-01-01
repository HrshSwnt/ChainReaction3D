import './ui/styles.css';
import { Renderer } from './render/renderer';
import { GameUI } from './ui/gameui';
import type { UIOptions } from './ui/gameui';
import { AudioManager } from './audio/manager';
import { createGame, makeMove, undoMove, getAIMove } from './game/engine';
import type { GameState } from './game/types';

class ChainReactionGame {
  private renderer: Renderer;
  private ui: GameUI;
  private audio: AudioManager;
  private state: GameState | null = null;
  private options: UIOptions = {
    boardSize: 7,
    playerCount: 2,
    aiCount: 0,
    amoledMode: false,
    tapToConfirm: false,
    soundEnabled: true,
  };
  private pendingCell: { x: number; y: number } | null = null;
  private isAnimating: boolean = false;

  constructor() {
    const app = document.getElementById('app')!;

    // Create canvas container
    const canvasContainer = document.createElement('div');
    canvasContainer.id = 'game-canvas';
    app.appendChild(canvasContainer);

    // Initialize renderer
    this.renderer = new Renderer(canvasContainer);

    // Initialize audio
    this.audio = new AudioManager();

    // Initialize UI
    this.ui = new GameUI(app, {
      onGameStart: (options) => this.startGame(options),
      onUndo: () => this.handleUndo(),
      onNewGame: () => this.handleNewGame(),
      onToggleAmoled: (enabled) => this.handleToggleAmoled(enabled),
      onToggleSound: (enabled) => this.handleToggleSound(enabled),
      onToggleTapToConfirm: (enabled) => this.handleToggleTapToConfirm(enabled),
    });

    // Setup input handlers
    this.setupInputHandlers(canvasContainer);

    // Start render loop
    this.renderer.start(canvasContainer);

    // Show setup
    this.ui.showSetup();
  }

  private setupInputHandlers(container: HTMLElement) {
    let isDragging = false;
    let startX = 0;
    let startY = 0;

    const handlePointerDown = (e: PointerEvent) => {
      if (this.state?.phase !== 'playing' || this.isAnimating) return;
      isDragging = true;
      startX = e.clientX;
      startY = e.clientY;
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (!this.state || this.state.phase !== 'playing') return;

      const cell = this.renderer.getCellFromScreen(e.clientX, e.clientY, container);
      this.renderer.setHoverCell(cell);
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (!isDragging || !this.state || this.state.phase !== 'playing' || this.isAnimating) {
        isDragging = false;
        return;
      }
      isDragging = false;

      // Check if it was a click (not a drag)
      const dx = Math.abs(e.clientX - startX);
      const dy = Math.abs(e.clientY - startY);
      if (dx > 10 || dy > 10) return;

      const cell = this.renderer.getCellFromScreen(e.clientX, e.clientY, container);
      if (!cell) return;

      if (this.options.tapToConfirm) {
        if (this.pendingCell && this.pendingCell.x === cell.x && this.pendingCell.y === cell.y) {
          // Second tap on same cell - confirm
          this.executeMove(cell.x, cell.y);
          this.pendingCell = null;
          this.renderer.setSelectedCell(null);
        } else {
          // First tap - select
          this.pendingCell = cell;
          this.renderer.setSelectedCell(cell);
        }
      } else {
        this.executeMove(cell.x, cell.y);
      }
    };

    container.addEventListener('pointerdown', handlePointerDown);
    container.addEventListener('pointermove', handlePointerMove);
    container.addEventListener('pointerup', handlePointerUp);
    container.addEventListener('pointerleave', () => {
      this.renderer.setHoverCell(null);
    });
  }

  private startGame(options: UIOptions) {
    this.options = options;
    this.audio.setEnabled(options.soundEnabled);
    this.renderer.setAmoledMode(options.amoledMode);
    this.renderer.setBoardSize(options.boardSize);

    if (options.amoledMode) {
      document.documentElement.classList.add('amoled');
    } else {
      document.documentElement.classList.remove('amoled');
    }

    this.state = createGame(options.playerCount, options.aiCount, options.boardSize);
    this.ui.showGame();
    this.ui.update(this.state);
    this.renderer.updateBoard(this.state.board);

    // Check if first player is AI
    this.checkAI();
  }

  private async executeMove(x: number, y: number) {
    if (!this.state || this.state.phase !== 'playing' || this.isAnimating) return;

    const currentPlayer = this.state.players[this.state.currentPlayerIndex];
    if (currentPlayer.isAI) return; // Don't allow manual moves for AI

    this.isAnimating = true;
    const result = makeMove(this.state, x, y);

    if (result.newState === this.state) {
      // Invalid move
      this.isAnimating = false;
      return;
    }

    this.state = result.newState;
    this.audio.playPlace();

    if (result.exploded) {
      this.audio.playExplosion();
      this.renderer.animateExplosion(result.captured);
    } else if (result.captured.length > 0) {
      this.audio.playCapture();
    }

    this.renderer.updateBoard(this.state.board);
    this.ui.update(this.state);

    // Wait for animation
    await this.delay(result.exploded ? 800 : 200);
    this.isAnimating = false;

    // Check game over
    if (this.state.phase === 'gameover') {
      if (this.state.winner !== null) {
        this.audio.playWin();
      }
      this.ui.showGameOver(this.state.winner);
      return;
    }

    // Check for next AI player
    await this.checkAI();
  }

  private async checkAI() {
    if (!this.state || this.state.phase !== 'playing') return;

    const currentPlayer = this.state.players[this.state.currentPlayerIndex];
    if (!currentPlayer.isAI) return;

    // Show AI thinking indicator
    this.ui.showAIThinking(true);
    this.isAnimating = true;
    await this.delay(800); // Think time with visual feedback

    const move = getAIMove(this.state);
    this.ui.showAIThinking(false);
    
    if (move) {
      // Temporarily clear isAnimating so executeMove can proceed
      this.isAnimating = false;
      await this.executeMove(move.x, move.y);
    } else {
      // AI has no valid moves, skip to next player
      this.state = {
        ...this.state,
        currentPlayerIndex: (this.state.currentPlayerIndex + 1) % this.state.players.length,
      };
      this.ui.update(this.state);
      this.isAnimating = false;
      // Check if next player is also AI
      await this.checkAI();
    }
  }

  private handleUndo() {
    if (!this.state || this.isAnimating) return;
    this.state = undoMove(this.state);
    this.renderer.updateBoard(this.state.board);
    this.ui.update(this.state);
    this.ui.hideGameOver();
    this.pendingCell = null;
    this.renderer.setSelectedCell(null);
  }

  private handleNewGame() {
    this.ui.showSetup();
    this.pendingCell = null;
    this.renderer.setSelectedCell(null);
    this.state = null;
  }

  private handleToggleAmoled(enabled: boolean) {
    this.options.amoledMode = enabled;
    this.renderer.setAmoledMode(enabled);
    if (enabled) {
      document.documentElement.classList.add('amoled');
    } else {
      document.documentElement.classList.remove('amoled');
    }
  }

  private handleToggleSound(enabled: boolean) {
    this.options.soundEnabled = enabled;
    this.audio.setEnabled(enabled);
  }

  private handleToggleTapToConfirm(enabled: boolean) {
    this.options.tapToConfirm = enabled;
    if (!enabled) {
      this.pendingCell = null;
      this.renderer.setSelectedCell(null);
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

// Initialize game when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => new ChainReactionGame());
} else {
  new ChainReactionGame();
}