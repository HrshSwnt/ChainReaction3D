import { EMOTES } from '../game/emotes';
import type { Emote } from '../game/emotes';
import { createElement } from './dom';
import { emoteKind } from './emotePicker';

const BUBBLE_MS = 3500;

/** A place beside a name, where what that player says shows up for a moment. */
export class EmoteSpot {
  readonly element = createElement('<span class="emote-spot" role="status"></span>');
  private timer?: ReturnType<typeof setTimeout>;

  showEmote(emote: Emote) {
    this.show(EMOTES[emote], emoteKind(emote));
  }

  show(text: string, kind: 'emoji' | 'words') {
    this.clear();
    const bubble = createElement(`<span class="emote-bubble ${kind}"></span>`);
    bubble.textContent = text;
    this.element.append(bubble);
    this.timer = setTimeout(() => this.clear(), BUBBLE_MS);
  }

  clear() {
    clearTimeout(this.timer);
    this.element.replaceChildren();
  }
}
