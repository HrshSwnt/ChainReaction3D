import { createElement, query } from './dom';

/** Announces the winner over the finished board. */
export class GameOverPanel {
  readonly element: HTMLElement;
  private readonly winnerText: HTMLElement;

  constructor(onPlayAgain: () => void) {
    this.element = createElement(`
      <div class="gameover-panel">
        <div class="gameover-content">
          <h2 role="status"></h2>
          <button type="button" class="primary-btn">Play Again</button>
        </div>
      </div>
    `);
    this.winnerText = query(this.element, 'h2');
    query(this.element, 'button').addEventListener('click', onPlayAgain);
  }

  setWinner(name: string) {
    this.winnerText.textContent = `${name} Wins!`;
  }
}
