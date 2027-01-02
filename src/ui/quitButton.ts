import { createElement } from './dom';
import { icon } from './icons/icons';

/** How long there is to confirm. */
const CONFIRM_MS = 3000;

/**
 * Ends a game on this device, or leaves an online room. Leaving affects other people, so
 * that takes a second tap.
 */
export class QuitButton {
  readonly element = createElement(
    '<button type="button" class="hud-btn quit-btn"></button>',
  ) as HTMLButtonElement;
  private online = false;
  /** Runs out if leaving is not confirmed. */
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly onQuit: () => void) {
    this.element.addEventListener('click', () => this.handleClick());
    this.reset();
  }

  setOnline(online: boolean) {
    if (online === this.online) return;
    this.online = online;
    this.reset();
  }

  /** Forgets a first tap. */
  reset() {
    clearTimeout(this.timer);
    this.timer = undefined;
    const label = this.online ? 'Leave' : 'Exit';
    this.element.innerHTML = `${icon('exit')} <span class="btn-label">${label}</span>`;
    this.element.title = this.online ? 'Leave the room' : 'Exit to the menu';
    this.element.ariaLabel = this.element.title;
  }

  private handleClick() {
    if (!this.online || this.timer !== undefined) {
      this.reset();
      this.onQuit();
      return;
    }
    this.element.innerHTML = 'Really<span class="btn-label"> leave</span>?';
    this.element.ariaLabel = 'Really leave?';
    this.timer = setTimeout(() => this.reset(), CONFIRM_MS);
  }
}
