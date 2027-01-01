import type { HudStatus } from '../app/controller';
import { EMOTES } from '../game/emotes';
import type { Emote } from '../game/emotes';
import { isAlive } from '../game/engine';
import { nameSuffix } from '../game/names';
import type { GameState, Player } from '../game/types';
import { PLAYER_COLORS } from '../theme';
import { createElement, query } from './dom';
import { emoteKind } from './emotePicker';

const BUBBLE_MS = 3500;

interface Item {
  element: HTMLElement;
  label: HTMLElement;
  bubble: HTMLElement;
  timer?: ReturnType<typeof setTimeout>;
}

/** Everyone in the game, with what they say in a bubble beside them. */
export class PlayerList {
  readonly element = createElement('<div class="hud-players"></div>');
  private players: readonly Player[] = [];
  private items: Item[] = [];

  update(state: GameState, status: Pick<HudStatus, 'you' | 'away'>) {
    // Kept for the whole game, so that updates do not interrupt bubbles.
    if (state.players !== this.players) this.rebuild(state.players);
    this.items.forEach(({ element, label }, id) => {
      const player = state.players[id];
      setPlayerLabel(label, player.name, playerSuffix(player, status));
      element.classList.toggle('active', id === state.currentPlayerId);
      element.classList.toggle('eliminated', !isAlive(state, id));
    });
  }

  showEmote(playerId: number, emote: Emote) {
    const item = this.items[playerId];
    if (!item) return;
    clearTimeout(item.timer);
    const bubble = createElement(`<span class="emote-bubble ${emoteKind(emote)}"></span>`);
    bubble.textContent = EMOTES[emote];
    item.bubble.replaceChildren(bubble);
    item.timer = setTimeout(() => item.bubble.replaceChildren(), BUBBLE_MS);
  }

  private rebuild(players: readonly Player[]) {
    this.items.forEach(({ timer }) => clearTimeout(timer));
    this.players = players;
    this.items = players.map(({ id }) => {
      const element = createElement(`
        <div class="player-item">
          <span class="player-dot"></span>
          <span class="player-label"></span>
          <span class="emote-spot" role="status"></span>
        </div>
      `);
      element.style.setProperty('--player-color', PLAYER_COLORS[id].hex);
      return {
        element,
        label: query(element, '.player-label'),
        bubble: query(element, '.emote-spot'),
      };
    });
    this.element.replaceChildren(...this.items.map(({ element }) => element));
  }
}

export function playerSuffix(player: Player, { you, away }: Pick<HudStatus, 'you' | 'away'>) {
  if (away.has(player.id)) return ' (Away)';
  return player.id === you ? ' (You)' : nameSuffix(player);
}

/**
 * Shows a name that shortens to fit, keeping what follows it in full. Names are typed by
 * players, so they are only ever inserted as text.
 */
export function setPlayerLabel(label: HTMLElement, name: string, suffix: string) {
  const nameElement = document.createElement('span');
  nameElement.className = 'player-name';
  nameElement.textContent = name;
  label.replaceChildren(nameElement, suffix);
  label.title = name;
}
