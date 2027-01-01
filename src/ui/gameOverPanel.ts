import { createElement, query } from './dom';

/** Announces the winner over the finished board. */
export class GameOverPanel {
  readonly element: HTMLElement;
  private readonly winnerText: HTMLElement;
  private readonly button: HTMLButtonElement;

  constructor(onContinue: () => void) {
    this.element = createElement(`
      <div class="gameover-panel">
        <div class="gameover-content">
          <h2 role="status"></h2>
          <button type="button" class="primary-btn"></button>
        </div>
      </div>
    `);
    this.winnerText = query(this.element, 'h2');
    this.button = query<HTMLButtonElement>(this.element, 'button');
    this.button.addEventListener('click', onContinue);
  }

  setResult(winnerName: string, online: boolean) {
    this.winnerText.textContent = `${winnerName} Wins!`;
    this.button.textContent = online ? 'Back to Room' : 'Play Again';
  }
}
