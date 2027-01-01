import type { HudStatus } from '../app/controller';
import { EMOTES } from '../game/emotes';
import type { Emote } from '../game/emotes';
import { isAlive } from '../game/engine';
import { nameSuffix } from '../game/names';
import { BAR_SIZE } from '../game/party';
import type { GameState, PartyState, Player, PowerUp } from '../game/types';
import { playerColor } from '../theme';
import { createElement, query } from './dom';
import { emoteKind } from './emotePicker';
import { getTrayOwner } from './powerTray';
import { POWER_UP_TEXTS } from './powerUpTexts';

const BUBBLE_MS = 3500;

interface Item {
  element: HTMLElement;
  label: HTMLElement;
  /** Saved power-ups, and the power bar below them. */
  saved: HTMLElement;
  bar: HTMLElement;
  bubble: HTMLElement;
  timer?: ReturnType<typeof setTimeout>;
}

/** Everyone in the game, with what they say in a bubble beside them. */
export class PlayerList {
  readonly element = createElement('<div class="hud-players"></div>');
  private players: readonly Player[] = [];
  private items: Item[] = [];

  update(state: GameState, status: Pick<HudStatus, 'you' | 'away' | 'hidesPowerUps'>) {
    // Kept for the whole game, so that updates do not interrupt bubbles.
    if (state.players !== this.players) this.rebuild(state.players);
    const trayOwner = getTrayOwner(state, status.you);
    this.items.forEach((item, id) => {
      const { element, label } = item;
      const player = state.players[id];
      setPlayerLabel(label, player.name, playerSuffix(player, status));
      element.classList.toggle('active', id === state.currentPlayerId);
      element.classList.toggle('eliminated', !isAlive(state, id));
      if (state.party && isAlive(state, id)) {
        showParty(item, state.party, id, status.hidesPowerUps && id !== trayOwner);
      } else {
        item.saved.hidden = item.bar.hidden = true;
      }
    });
  }

  showEmote(playerId: number, emote: Emote) {
    this.showBubble(playerId, EMOTES[emote], emoteKind(emote));
  }

  showPowerUp(playerId: number, powerUp: PowerUp) {
    const { icon, name } = POWER_UP_TEXTS[powerUp];
    this.showBubble(playerId, `${icon} ${name}`, 'words');
  }

  private showBubble(playerId: number, text: string, kind: string) {
    const item = this.items[playerId];
    if (!item) return;
    clearTimeout(item.timer);
    const bubble = createElement(`<span class="emote-bubble ${kind}"></span>`);
    bubble.textContent = text;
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
          <span class="saved-power-ups" role="img"></span>
          <span class="power-bar" role="img"></span>
          <span class="emote-spot" role="status"></span>
        </div>
      `);
      element.style.setProperty('--player-color', playerColor(id));
      return {
        element,
        label: query(element, '.player-label'),
        saved: query(element, '.saved-power-ups'),
        bar: query(element, '.power-bar'),
        bubble: query(element, '.emote-spot'),
      };
    });
    this.element.replaceChildren(...this.items.map(({ element }) => element));
  }
}

/** Shows a player's power bar and saved power-ups. `isSecret` only tells how many. */
function showParty({ saved, bar }: Item, party: PartyState, id: number, isSecret: boolean) {
  const points = Math.min(BAR_SIZE, party.points[id]);
  bar.hidden = false;
  bar.style.setProperty('--filled', String(points / BAR_SIZE));
  bar.ariaLabel = `Power bar: ${points} of ${BAR_SIZE}`;

  const texts = party.saved[id].map((powerUp) => POWER_UP_TEXTS[powerUp]);
  const isGrounded = party.grounded.includes(id);
  const icons = texts.map(({ icon }) => (isSecret ? '❓' : icon));
  const names = isSecret ? [`${texts.length} power-ups`] : texts.map(({ name }) => name);
  saved.hidden = texts.length === 0 && !isGrounded;
  saved.textContent = [...icons, ...(isGrounded ? ['🔒'] : [])].join('');
  saved.ariaLabel = saved.title = [...names, ...(isGrounded ? ['held back'] : [])].join(', ');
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
