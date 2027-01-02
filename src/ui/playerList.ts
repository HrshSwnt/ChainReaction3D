import type { HudStatus } from '../app/controller';
import type { Emote } from '../game/emotes';
import { isAlive } from '../game/engine';
import { nameSuffix } from '../game/names';
import { BAR_SIZE, getsHelp } from '../game/party';
import type { GameState, Player, PowerUp } from '../game/types';
import { playerColor } from '../theme';
import { createElement, query } from './dom';
import { EmoteSpot } from './emoteSpot';
import { icon } from './icons/icons';
import { getTrayOwner } from './powerTray';
import { POWER_UP_TEXTS } from './powerUpTexts';

interface Item {
  element: HTMLElement;
  label: HTMLElement;
  /** Saved power-ups, and the power bar below them. */
  saved: HTMLElement;
  bar: HTMLElement;
  bubble: EmoteSpot;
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
        showParty(item, state, id, status.hidesPowerUps && id !== trayOwner);
      } else {
        item.saved.hidden = item.bar.hidden = true;
      }
    });
  }

  showEmote(playerId: number, emote: Emote) {
    this.items[playerId]?.bubble.showEmote(emote);
  }

  showPowerUp(playerId: number, powerUp: PowerUp) {
    const { icon, name } = POWER_UP_TEXTS[powerUp];
    this.items[playerId]?.bubble.show(`{${icon}} ${name}`, 'words');
  }

  private rebuild(players: readonly Player[]) {
    this.items.forEach(({ bubble }) => bubble.clear());
    this.players = players;
    this.items = players.map(({ id }) => {
      const element = createElement(`
        <div class="player-item">
          <span class="player-dot"></span>
          <span class="player-label"></span>
          <span class="saved-power-ups" role="img"></span>
          <span class="power-bar" role="img"></span>
        </div>
      `);
      element.style.setProperty('--player-color', playerColor(id));
      const bubble = new EmoteSpot();
      element.append(bubble.element);
      return {
        element,
        label: query(element, '.player-label'),
        saved: query(element, '.saved-power-ups'),
        bar: query(element, '.power-bar'),
        bubble,
      };
    });
    this.element.replaceChildren(...this.items.map(({ element }) => element));
  }
}

/** Shows a player's power bar and saved power-ups. `isSecret` only tells how many. */
function showParty({ saved, bar }: Item, { board, party: state }: GameState, id: number, isSecret: boolean) {
  const party = state!;
  const points = Math.min(BAR_SIZE, party.points[id]);
  bar.hidden = false;
  bar.style.setProperty('--filled', String(points / BAR_SIZE));
  bar.ariaLabel = `Power bar: ${points} of ${BAR_SIZE}`;

  const texts = party.saved[id].map((powerUp) => POWER_UP_TEXTS[powerUp]);
  const isGrounded = party.grounded.includes(id);
  const isSkipping = party.skipped[id] === 'due';
  const icons = texts.map((text) => (isSecret ? 'secret' : text.icon));
  const count = texts.length === 1 ? '1 power-up' : `${texts.length} power-ups`;
  const names = isSecret ? (texts.length > 0 ? [count] : []) : texts.map(({ name }) => name);
  const isHelped = getsHelp(party, board, id);
  saved.hidden = texts.length === 0 && !isGrounded && !isSkipping && !isHelped;
  if (isGrounded) icons.push('heldBack');
  if (isSkipping) icons.push('skip');
  if (isHelped) icons.unshift('comeback');
  saved.innerHTML = icons.map(icon).join('');
  saved.ariaLabel = saved.title = [
    ...(isHelped ? ['catching up'] : []),
    ...names,
    ...(isGrounded ? ['held back'] : []),
    ...(isSkipping ? ['misses a turn'] : []),
  ].join(', ');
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
