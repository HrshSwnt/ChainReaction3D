import type { TrayStatus } from '../app/tutorial';
import { canUsePowerUp, getMover, isAlive } from '../game/engine';
import { BAR_SIZE, canPick, getRoom, getsHelp, hasRoom } from '../game/party';
import { isUseful } from '../game/powerUps';
import type { Action, GameState, PartyState, PowerUp } from '../game/types';
import { playerColor } from '../theme';
import { createElement, query } from './dom';
import { icon } from './icons/icons';
import { POWER_UP_TEXTS } from './powerUpTexts';

export interface PowerTrayHandlers {
  onPickPowerUp(powerUp: PowerUp): void;
  onAimPowerUp(powerUp: PowerUp): void;
  onCancelPowerUp(): void;
  onConfirmPowerUp(): void;
}

/** What the tray shows: a line of text, then power-ups to tap or what to do with one. */
type Content =
  | { kind: 'aim'; label: string; powerUp: PowerUp }
  | { kind: 'offer'; label: string; powerUps: readonly PowerUp[]; hinted: PowerUp | null }
  | {
      kind: 'saved';
      label: string;
      powerUps: { powerUp: PowerUp; isEnabled: boolean }[];
      hinted: PowerUp | null;
      hasCrates: boolean;
      hasSlot: boolean;
    };

/** What the sign for those who are catching up means. */
const HELP_TEXT = 'Catching up: more and better power-ups';

/** The power bar and power-ups of whoever is playing on this device. */
export class PowerTray {
  readonly element = createElement(`
    <div class="power-tray" role="group" aria-label="Power-ups">
      <div class="tray-top">
        <span class="tray-label" aria-live="polite"></span>
        <span class="catching-up" role="img" aria-label="Catching up" title="${HELP_TEXT}">${icon('comeback')}</span>
        <span class="power-pips" role="img">${'<span></span>'.repeat(BAR_SIZE)}</span>
      </div>
      <div class="tray-body"></div>
    </div>
  `);
  private readonly label = query(this.element, '.tray-label');
  private readonly pips = query(this.element, '.power-pips');
  private readonly help = query(this.element, '.catching-up');
  private readonly body = query(this.element, '.tray-body');
  /** What is on screen, so that updates only rebuild it when something changed. */
  private shown = '';

  constructor(private readonly handlers: PowerTrayHandlers) {}

  update(state: GameState, status: TrayStatus) {
    const playerId = getTrayOwner(state, status.you);
    this.element.hidden = playerId === null;
    if (playerId === null) return;

    this.element.style.setProperty('--player-color', playerColor(playerId));
    this.help.hidden = !getsHelp(state.party!, state.board, playerId);
    const points = Math.min(BAR_SIZE, state.party!.points[playerId]);
    this.pips.ariaLabel = `Power bar: ${points} of ${BAR_SIZE}`;
    [...this.pips.children].forEach((pip, i) => pip.classList.toggle('filled', i < points));

    const content = describe(state, status, playerId);
    const key = JSON.stringify(content);
    if (key === this.shown) return;
    this.shown = key;
    this.label.textContent = content.label;
    this.body.replaceChildren(...this.build(content));
    this.body.classList.toggle('crowded', this.body.children.length > 2);
  }

  private build(content: Content): HTMLElement[] {
    const { onPickPowerUp, onAimPowerUp, onCancelPowerUp, onConfirmPowerUp } = this.handlers;
    if (content.kind === 'aim') {
      const text = POWER_UP_TEXTS[content.powerUp];
      const row = createElement(`<div class="aim-row"><p>${icon(text.icon)} ${text.prompt}</p></div>`);
      if (content.powerUp === 'scatter') {
        row.append(createTextButton('Drop', 'drop-btn', onConfirmPowerUp));
      }
      row.append(createTextButton('Cancel', '', onCancelPowerUp));
      return [row];
    }
    if (content.kind === 'offer') {
      return content.powerUps.map((powerUp) =>
        createPowerButton(powerUp, true, powerUp === content.hinted, () => onPickPowerUp(powerUp)),
      );
    }

    if (content.powerUps.length === 0) {
      const sources = content.hasCrates ? 'reactions or open crates' : 'reactions';
      return [createElement(`<p class="tray-hint">Set off ${sources} to get some</p>`)];
    }
    const buttons = content.powerUps.map(({ powerUp, isEnabled }) =>
      createPowerButton(powerUp, isEnabled, powerUp === content.hinted, () => onAimPowerUp(powerUp)),
    );
    return content.hasSlot ? [...buttons, createElement('<span class="power-slot"></span>')] : buttons;
  }
}

/**
 * Whose power-ups this device shows in full: its player's, or on a shared device those of
 * whoever is moving. If everyone else is an AI, that is the same person all game.
 */
export function getTrayOwner(state: GameState, you: number | null): number | null {
  if (!state.party) return null;
  const people = state.players.filter(({ isAI }) => !isAI).map(({ id }) => id);
  const mover = getMover(state);
  const id = you ?? (people.length === 1 ? people[0] : mover.isAI ? null : mover.id);
  return id !== null && isAlive(state, id) ? id : null;
}

function describe(state: GameState, status: TrayStatus, playerId: number): Content {
  const { canUsePowerUps, aiming, hint } = status;
  const party = state.party!;
  const isUp = canUsePowerUps && state.currentPlayerId === playerId && state.moverId === playerId;
  if (isUp && aiming) return { kind: 'aim', label: POWER_UP_TEXTS[aiming].name, powerUp: aiming };

  const hinted = isUp && hint ? findHintedPowerUp(hint) : null;
  const offer = party.offers[playerId];
  const saved = party.saved[playerId];
  const isUseOrLose = party.stackSize === 0;
  if (offer && isUp && canPick(party, playerId)) {
    const label = isUseOrLose ? 'Choose one for now' : 'Bar full! Choose one';
    return { kind: 'offer', label, powerUps: offer, hinted };
  }

  const powerUps = saved.map((powerUp) => ({
    powerUp,
    isEnabled: isUp && canUsePowerUp(state, powerUp) && isUseful(state, powerUp),
  }));
  let label = 'Power-ups';
  if (isUp && party.used > 0) label = describeUsed(party);
  else if (isUseOrLose && saved.length > 0) label = isUp ? 'Use it now or lose it' : 'For your next turn';
  else if (offer) label = hasRoom(party, playerId) ? 'Bar full!' : 'Bar full: use one first';
  const hasSlot = saved.length < getRoom(party);
  return { kind: 'saved', label, powerUps, hinted, hasCrates: party.hasCrates, hasSlot };
}

function describeUsed({ used, usesPerTurn }: PartyState): string {
  if (used < usesPerTurn) return `${usesPerTurn - used} more this turn`;
  return used === 1 ? 'One used this turn' : `All ${used} used this turn`;
}

function findHintedPowerUp(hint: Action): PowerUp | null {
  if (typeof hint !== 'object' || 'x' in hint) return null;
  return 'pick' in hint ? hint.pick : hint.use;
}

function createPowerButton(
  powerUp: PowerUp,
  isEnabled: boolean,
  isHinted: boolean,
  onClick: () => void,
) {
  const { name, effect, prompt, ...text } = POWER_UP_TEXTS[powerUp];
  const button = createElement(`
    <button type="button" class="power-btn" title="${prompt}">
      <span class="power-icon">${icon(text.icon)}</span>
      <span><b>${name}</b> <span class="power-effect">${effect}</span></span>
    </button>
  `) as HTMLButtonElement;
  button.disabled = !isEnabled;
  button.classList.toggle('hinted', isHinted);
  if (isHinted) button.ariaDescription = 'Hint: this one';
  button.addEventListener('click', onClick);
  return button;
}

function createTextButton(text: string, className: string, onClick: () => void) {
  const button = createElement(
    `<button type="button" class="hud-btn ${className}">${text}</button>`,
  );
  button.addEventListener('click', onClick);
  return button;
}
