import { createElement, query } from './dom';

/**
 * Comes before the main menu. Most browsers allow sound only after a tap, so this asks for one, to
 * have music from the start of the menu.
 */
export class TitleScreen {
  readonly element = createElement(`
    <div class="title-screen">
      <h1>Chain Reaction 3D</h1>
      <button type="button">Tap to start</button>
    </div>
  `);
  private readonly button = query(this.element, 'button');
  private isPressed = false;

  constructor(private readonly onStart: () => void) {
    this.button.addEventListener('click', onStart);
    for (const event of ['pointerdown', 'keydown']) {
      this.button.addEventListener(event, () => (this.isPressed = true));
    }
  }

  focus() {
    this.button.focus({ preventScroll: true });
  }

  /** Call when there is no need to ask. */
  skip() {
    // The press that allowed the sound is not over yet. Without this screen, a button of the menu
    // could get the rest of it.
    if (!this.element.hidden && !this.isPressed) this.onStart();
  }
}
