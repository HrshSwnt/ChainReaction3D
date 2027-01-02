import { playerColor } from '../theme';
import { createElement, query } from './dom';
import { icon } from './icons/icons';

/** Someone in the next game. */
interface Entry {
  name: string;
  /** Such as "AI", or an empty text. */
  note: string;
}

/** Changes who takes their turn after whom. */
export class OrderDialog {
  readonly element = createElement(`
    <dialog class="player-dialog order-dialog" aria-labelledby="order-title">
      <div class="player-dialog-content">
        <h2 id="order-title">Turn Order</h2>
        <p>After a change, whoever is on top starts the next game. From then on, everyone takes turns to start.</p>
        <ol class="name-list"></ol>
        <button type="button" class="secondary-btn shuffle-btn">${icon('shuffle')} Shuffle</button>
        <button type="button" class="text-btn close-btn">Done</button>
      </div>
    </dialog>
  `) as HTMLDialogElement;
  private readonly list = query(this.element, 'ol');
  private entries: readonly Entry[] = [];
  /** The seat of whoever starts the next game. */
  private first = 0;

  /** `onOrder` gets the seats that everyone has now, in the new order. */
  constructor(private readonly onOrder: (seats: number[]) => void) {
    query(this.element, '.shuffle-btn').addEventListener('click', () => this.shuffle());
    query(this.element, '.close-btn').addEventListener('click', () => this.close());
    this.element.addEventListener('click', (event) => {
      if (event.target === this.element) this.close();
    });
  }

  open() {
    this.show();
    this.element.showModal();
  }

  close() {
    this.element.close();
  }

  /** People can come and go while it is open. */
  update(entries: readonly Entry[], first: number) {
    this.entries = entries;
    this.first = first;
    if (this.element.open) this.show();
  }

  private show() {
    this.list.replaceChildren(...this.entries.map((entry, seat) => this.createRow(entry, seat)));
  }

  private createRow({ name, note }: Entry, seat: number): HTMLElement {
    const row = createElement(`
      <li class="name-row">
        <span class="player-dot"></span>
        <span class="player-name"></span>
        <span class="name-suffix"></span>
        <span class="starts">Starts</span>
        <button type="button" class="up-btn">${icon('up')}</button>
        <button type="button" class="down-btn">${icon('down')}</button>
      </li>
    `);
    row.style.setProperty('--player-color', playerColor(seat));
    // Names come from other people, so they are only ever inserted as text.
    query(row, '.player-name').textContent = name;
    query(row, '.name-suffix').textContent = note && `(${note})`;
    query(row, '.starts').hidden = seat !== this.first;
    for (const [selector, step, label] of [
      ['.up-btn', -1, `Move ${name} up`],
      ['.down-btn', 1, `Move ${name} down`],
    ] as const) {
      const button = query<HTMLButtonElement>(row, selector);
      button.ariaLabel = label;
      button.disabled = !this.entries[seat + step];
      button.addEventListener('click', () => this.move(seat, seat + step, selector));
    }
    return row;
  }

  private move(from: number, to: number, pressed: string) {
    const seats = this.entries.map((_, seat) => seat);
    [seats[from], seats[to]] = [seats[to], seats[from]];
    this.onOrder(seats);
    // The rows are new, so this keeps the same player at hand for whoever uses a keyboard.
    const row = this.list.children[to];
    const buttons = [row?.querySelector<HTMLButtonElement>(pressed), ...(row?.querySelectorAll('button') ?? [])];
    buttons.find((button) => button && !button.disabled)?.focus();
  }

  private shuffle() {
    const seats = this.entries.map((_, seat) => seat);
    for (let i = seats.length - 1; i > 0; i--) {
      const other = Math.floor(Math.random() * (i + 1));
      [seats[i], seats[other]] = [seats[other], seats[i]];
    }
    this.onOrder(seats);
  }
}
