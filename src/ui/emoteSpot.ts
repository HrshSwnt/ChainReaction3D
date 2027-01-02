import { EMOTES } from '../game/emotes';
import type { Emote } from '../game/emotes';
import { createElement } from './dom';
import { emoteKind } from './emotePicker';
import { withIcons } from './icons/icons';

const BUBBLE_MS = 3500;

/** A place beside a name, where what that player says shows up for a moment. */
export class EmoteSpot {
  readonly element = createElement('<span class="emote-spot" role="status"></span>');
  private timer?: ReturnType<typeof setTimeout>;

  showEmote(emote: Emote) {
    const kind = emoteKind(emote);
    this.show(EMOTES[emote], kind, kind === 'picture' ? emote : undefined);
  }

  /** The text is one of the game's own. `label` says what a picture shows. */
  show(text: string, kind: 'picture' | 'words', label?: string) {
    this.clear();
    const bubble = createElement(`<span class="emote-bubble ${kind}"></span>`);
    bubble.innerHTML = withIcons(text);
    if (label) {
      bubble.role = 'img';
      bubble.ariaLabel = label;
    }
    this.element.append(bubble);
    this.timer = setTimeout(() => this.clear(), BUBBLE_MS);
  }

  clear() {
    clearTimeout(this.timer);
    this.element.replaceChildren();
  }
}
