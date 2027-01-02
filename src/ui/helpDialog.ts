import { HELP_TOPICS } from '../app/helpCards';
import type { HelpCard, HelpTopic } from '../app/helpCards';
import { prefersReducedMotion } from '../reducedMotion';
import { createElement, query } from './dom';
import { createPicture } from './helpPicture';
import { icon, withIcons } from './icons/icons';
import { MOVE_MS, getEasing } from './motion';

/** How far a finger has to move to the side to turn a card. */
const SWIPE_PX = 40;

interface HelpOptions {
  /** Starts with this card instead of the list of topics. */
  card?: string;
  /** Leaves out what only applies to one device. */
  inRoom: boolean;
  /** Whether lessons can be started from here. */
  canLearn: boolean;
}

/** Explains the game in short cards, one topic after another. */
export class HelpDialog {
  readonly element = createElement(`
    <dialog class="help-dialog" tabindex="-1" aria-labelledby="help-title">
      <div class="help-content">
        <div class="menu-header">
          <h2 id="help-title"></h2>
          <span class="help-count"></span>
          <button type="button" class="link-btn close-btn">Close</button>
        </div>
        <div class="help-page" aria-live="polite"></div>
        <div class="help-nav">
          <button type="button" class="secondary-btn back-btn">Back</button>
          <span class="help-dots" aria-hidden="true"></span>
          <button type="button" class="primary-btn next-btn">Next</button>
        </div>
      </div>
    </dialog>
  `) as HTMLDialogElement;
  private readonly title = query(this.element, 'h2');
  private readonly count = query(this.element, '.help-count');
  private readonly page = query(this.element, '.help-page');
  private readonly nav = query(this.element, '.help-nav');
  private readonly dots = query(this.element, '.help-dots');
  private readonly nextButton = query(this.element, '.next-btn');
  private options: HelpOptions = { inRoom: false, canLearn: false };
  /** Which card is open, or null for the list of topics. */
  private current: { topic: number; card: number } | null = null;
  /** Aborted when a card closes, so that its picture stops. */
  private playing: AbortController | null = null;

  constructor(
    private readonly onTry: (lesson: string) => void,
    /** Stands in for the title during a vote. */
    voteNotice: HTMLElement,
  ) {
    this.title.before(voteNotice);
    query(this.element, '.close-btn').addEventListener('click', () => this.close());
    query(this.element, '.back-btn').addEventListener('click', () => this.turn(-1));
    this.nextButton.addEventListener('click', () => this.turn(1));
    // The dialog's content fills it, so only the backdrop leads to a click on itself.
    this.element.addEventListener('click', (event) => {
      if (event.target === this.element) this.close();
    });
    this.element.addEventListener('close', () => {
      // This comes a little late, when it may be open again.
      if (!this.element.open) this.playing?.abort();
    });
    this.element.addEventListener('keydown', ({ key }) => {
      if (key === 'ArrowLeft') this.turn(-1);
      if (key === 'ArrowRight') this.turn(1);
    });
    this.listenForSwipes();
  }

  open(options: HelpOptions) {
    this.options = options;
    const topic = HELP_TOPICS.findIndex(({ cards }) => cards.some(({ id }) => id === options.card));
    const card = topic < 0 ? -1 : this.listCards(topic).findIndex(({ id }) => id === options.card);
    this.show(card < 0 ? null : { topic, card });
    if (!this.element.open) this.element.showModal();
  }

  close() {
    this.element.close();
  }

  private listCards(topic: number): HelpCard[] {
    return HELP_TOPICS[topic].cards.filter(({ isLocal }) => !isLocal || !this.options.inRoom);
  }

  /** Goes on to the next card or back to the last one, from topic to topic. */
  private turn(by: 1 | -1) {
    if (!this.current) {
      if (by === 1) this.show({ topic: 0, card: 0 }, by);
      return;
    }
    const { topic } = this.current;
    const card = this.current.card + by;
    if (card < 0) this.show(null, by);
    else if (card < this.listCards(topic).length) this.show({ topic, card }, by);
    else if (topic + 1 < HELP_TOPICS.length) this.show({ topic: topic + 1, card: 0 }, by);
    else this.close();
  }

  private show(open: { topic: number; card: number } | null, by: 1 | -1 | 0 = 0) {
    this.playing?.abort();
    this.playing = new AbortController();
    this.current = open;
    this.nav.hidden = !open;
    if (!open) {
      this.title.textContent = 'Help';
      this.count.textContent = '';
      this.page.replaceChildren(this.createTopics());
    } else {
      const cards = this.listCards(open.topic);
      const card = cards[open.card];
      this.title.textContent = HELP_TOPICS[open.topic].title;
      this.count.textContent = `${open.card + 1} of ${cards.length}`;
      this.dots.innerHTML = cards.map((_, i) => `<i class="${i === open.card ? 'current' : ''}"></i>`).join('');
      const isLast = open.topic + 1 === HELP_TOPICS.length && open.card + 1 === cards.length;
      this.nextButton.textContent = isLast ? 'Done' : 'Next';
      this.page.replaceChildren(this.createCard(card, this.playing.signal));
    }
    // The button that had it may be gone, and then the arrow keys would do nothing.
    if (this.element.open && !this.element.contains(document.activeElement)) this.element.focus();
    if (by === 0 || prefersReducedMotion()) return;
    const frames = [{ opacity: 0, transform: `translateX(${by * 28}px)` }, { opacity: 1, transform: 'none' }];
    this.page.firstElementChild!.animate(frames, { duration: MOVE_MS, easing: getEasing('--slide-ease') });
  }

  private createTopics(): HTMLElement {
    const list = createElement('<div class="help-topics"></div>');
    list.append(...HELP_TOPICS.map((topic, i) => this.createTopic(topic, i)));
    return list;
  }

  private createTopic({ title, icon: name }: HelpTopic, topic: number): HTMLElement {
    const button = createElement(`
      <button type="button" class="topic-btn">${icon(name)}<span>${title}</span></button>
    `);
    button.addEventListener('click', () => this.show({ topic, card: 0 }, 1));
    return button;
  }

  private createCard({ title, text, picture, lesson }: HelpCard, signal: AbortSignal): HTMLElement {
    const card = createElement(`
      <article class="help-card">
        <div class="help-picture"></div>
        <div class="help-text">
          <h3>${withIcons(title)}</h3>
          <p>${withIcons(text)}</p>
        </div>
      </article>
    `);
    const shown = createPicture(picture);
    query(card, '.help-picture').append(shown.element);
    shown.play(signal);
    if (lesson && this.options.canLearn) {
      const button = createElement(
        `<button type="button" class="secondary-btn try-btn">${icon('learn')} Try It</button>`,
      );
      button.addEventListener('click', () => this.onTry(lesson));
      query(card, '.help-text').append(button);
    }
    return card;
  }

  private listenForSwipes() {
    let start: { id: number; x: number; y: number } | null = null;
    this.page.addEventListener('pointerdown', ({ pointerId, clientX, clientY, isPrimary }) => {
      start = isPrimary ? { id: pointerId, x: clientX, y: clientY } : null;
    });
    this.element.addEventListener('pointerup', ({ pointerId, clientX, clientY }) => {
      if (!start || start.id !== pointerId) return;
      const [dx, dy] = [clientX - start.x, clientY - start.y];
      start = null;
      if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > 2 * Math.abs(dy)) this.turn(dx < 0 ? 1 : -1);
    });
    this.element.addEventListener('pointercancel', () => (start = null));
  }
}
