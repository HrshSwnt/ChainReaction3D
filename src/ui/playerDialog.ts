import { createElement, query } from './dom';
import { icon } from './icons/icons';

interface PlayerDialogHandlers {
  /** Null means nobody is the co-host. */
  onCoHost(name: string | null): void;
  onHandOver(name: string): void;
}

/** What a host can do with another player in the room. */
export class PlayerDialog {
  readonly element = createElement(`
    <dialog class="player-dialog" aria-labelledby="player-dialog-title">
      <div class="player-dialog-content">
        <h2 id="player-dialog-title"></h2>
        <p>If you leave, the co-host ${icon('coHost')} becomes the host. Without one, it is whoever joined first.</p>
        <button type="button" class="secondary-btn co-host-btn"></button>
        <button type="button" class="secondary-btn hand-over-btn">Make Host Now</button>
        <button type="button" class="text-btn close-btn">Cancel</button>
      </div>
    </dialog>
  `) as HTMLDialogElement;
  private readonly coHostButton = query(this.element, '.co-host-btn');
  /** Nobody in a room shares a name. */
  private name = '';
  private isCoHost = false;

  constructor(handlers: PlayerDialogHandlers) {
    this.coHostButton.addEventListener('click', () => {
      this.element.close();
      handlers.onCoHost(this.isCoHost ? null : this.name);
    });
    query(this.element, '.hand-over-btn').addEventListener('click', () => {
      this.element.close();
      handlers.onHandOver(this.name);
    });
    query(this.element, '.close-btn').addEventListener('click', () => this.element.close());
    this.element.addEventListener('click', (event) => {
      if (event.target === this.element) this.element.close();
    });
  }

  open(name: string, isCoHost: boolean) {
    this.name = name;
    this.isCoHost = isCoHost;
    // Names come from other people, so they are only ever inserted as text.
    query(this.element, 'h2').textContent = name;
    this.coHostButton.textContent = isCoHost ? 'Remove as Co-Host' : 'Make Co-Host';
    this.element.showModal();
  }

  /** Closes if the player it is about is not among these. */
  keepOnlyFor(names: string[]) {
    if (!names.includes(this.name)) this.element.close();
  }
}
