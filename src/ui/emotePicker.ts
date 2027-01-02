import { EMOTES, EMOTE_IDS } from '../game/emotes';
import type { Emote } from '../game/emotes';
import { createElement, query } from './dom';
import { withIcons } from './icons/icons';
import { createToggle } from './toggle';

interface EmotePickerHandlers {
  onEmote(emote: Emote): void;
  onMute(muted: boolean): void;
}

/**
 * Lets the player pick something to say. It is modal, so that a tap to dismiss it
 * cannot also place a ball.
 */
export class EmotePicker {
  readonly element = createElement(`
    <dialog class="emote-picker" aria-label="Send a message">
      <div class="emote-content">
        <div class="emote-list"></div>
      </div>
    </dialog>
  `) as HTMLDialogElement;

  constructor(handlers: EmotePickerHandlers) {
    query(this.element, '.emote-list').append(
      ...EMOTE_IDS.map((emote) => {
        const button = createElement(
          `<button type="button" class="emote-btn ${emoteKind(emote)}">${withIcons(EMOTES[emote])}</button>`,
        );
        if (emoteKind(emote) === 'picture') button.ariaLabel = emote;
        button.addEventListener('click', () => {
          this.close();
          handlers.onEmote(emote);
        });
        return button;
      }),
    );
    query(this.element, '.emote-content').append(
      createToggle('Mute others', handlers.onMute).element,
    );
    this.element.addEventListener('click', (event) => {
      if (event.target === this.element) this.close();
    });
  }

  open() {
    this.element.showModal();
  }

  close() {
    this.element.close();
  }
}

/** Pictures are shown larger than words. */
export function emoteKind(emote: Emote): 'picture' | 'words' {
  return EMOTES[emote].startsWith('{') ? 'picture' : 'words';
}
