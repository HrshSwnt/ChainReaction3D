import type { GameOptions } from '../app/settings';
import { getRoom } from '../game/party';
import { STACK_SIZES, USE_LIMITS, ZONE_CHOICES } from '../game/types';
import type { StackSize, UseLimit, ZoneChoice } from '../game/types';
import { createElement, query } from './dom';
import { helpMark } from './helpMark';
import { createToggle } from './toggle';

export type PartyChoices = Pick<
  GameOptions,
  | 'hidePowerUps'
  | 'hasCrates'
  | 'zones'
  | 'hasSpecialCells'
  | 'stackSize'
  | 'usesPerTurn'
  | 'hasCatchUp'
>;

/** Those that change what is on the board. Votes are about these. */
type BoardChoices = Pick<PartyChoices, 'hasCrates' | 'zones' | 'hasSpecialCells'>;

const ZONE_NAMES: Record<ZoneChoice, string> = {
  mixed: 'Mixed',
  closed: 'Closed',
  clear: 'Clear',
  freeze: 'Freeze',
  none: 'None',
};

/** Everything there is to choose about Party games, in a window because the menu has no room for it. */
export class PartyDialog {
  readonly element = createElement(`
    <dialog class="player-dialog party-dialog" aria-labelledby="party-title">
      <div class="player-dialog-content">
        <h2 id="party-title">Party Options ${helpMark('mode', 'Party mode')}</h2>
        <div class="party-group" role="group" aria-label="Power-ups">
          <h3>Power-ups</h3>
          <div class="select-row">
            <span>Save up to${helpMark('stack', 'Save up to')}</span>
            <select class="stack-size" aria-label="Save up to"></select>
          </div>
          <div class="select-row">
            <span>Use per turn${helpMark('stack', 'Use per turn')}</span>
            <select class="uses-per-turn" aria-label="Use per turn"></select>
          </div>
          <p class="note"></p>
        </div>
        <div class="party-group" role="group" aria-label="Board">
          <h3>Board</h3>
          <div class="select-row">
            <span>Zones${helpMark('zones', 'Zones')}</span>
            <select class="zones" aria-label="Zones"></select>
          </div>
        </div>
        <button type="button" class="text-btn close-btn">Done</button>
      </div>
    </dialog>
  `) as HTMLDialogElement;
  private readonly stack = query<HTMLSelectElement>(this.element, '.stack-size');
  private readonly uses = query<HTMLSelectElement>(this.element, '.uses-per-turn');
  private readonly note = query(this.element, '.note');
  private readonly zones = query<HTMLSelectElement>(this.element, '.zones');
  private readonly catchUp: ReturnType<typeof createToggle>;
  private readonly secrecy: ReturnType<typeof createToggle>;
  private readonly crates: ReturnType<typeof createToggle>;
  private readonly specials: ReturnType<typeof createToggle>;
  private choices: PartyChoices | null = null;

  constructor(private readonly onChange: (choices: PartyChoices) => void) {
    const nameStack = (size: StackSize) => (size === 0 ? '0: use or lose' : String(size));
    this.stack.append(...STACK_SIZES.map((size) => new Option(nameStack(size), String(size))));
    this.uses.append(...USE_LIMITS.map((limit) => new Option(String(limit))));
    this.zones.append(...ZONE_CHOICES.map((zone) => new Option(ZONE_NAMES[zone], zone)));
    this.stack.addEventListener('change', () => {
      const stackSize = Number(this.stack.value) as StackSize;
      const most = getRoom({ stackSize }) as UseLimit;
      const { usesPerTurn } = this.choices!;
      this.change({ stackSize, usesPerTurn: usesPerTurn > most ? most : usesPerTurn });
    });
    this.uses.addEventListener('change', () =>
      this.change({ usesPerTurn: Number(this.uses.value) as UseLimit }),
    );
    this.zones.addEventListener('change', () => this.change({ zones: this.zones.value as ZoneChoice }));

    this.catchUp = createToggle('Rubber-banding', (hasCatchUp) => this.change({ hasCatchUp }), 'catchUp');
    this.secrecy = createToggle('Keep secret', (hidePowerUps) => this.change({ hidePowerUps }), 'secret');
    this.crates = createToggle('Crates', (hasCrates) => this.change({ hasCrates }), 'crates');
    this.specials = createToggle(
      'Special cells',
      (hasSpecialCells) => this.change({ hasSpecialCells }),
      'specials',
    );
    this.note.before(this.secrecy.element, this.catchUp.element);
    const [, board] = this.element.querySelectorAll('.party-group');
    board.querySelector('h3')!.after(this.crates.element);
    board.append(this.specials.element);

    query(this.element, '.close-btn').addEventListener('click', () => this.close());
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

  update(choices: PartyChoices) {
    this.choices = choices;
    this.stack.value = String(choices.stackSize);
    for (const option of this.uses.options) {
      option.disabled = Number(option.value) > getRoom(choices);
    }
    this.uses.value = String(choices.usesPerTurn);
    this.uses.disabled = getRoom(choices) === 1;
    this.zones.value = choices.zones;
    this.catchUp.input.checked = choices.hasCatchUp;
    this.secrecy.input.checked = choices.hidePowerUps;
    this.crates.input.checked = choices.hasCrates;
    this.specials.input.checked = choices.hasSpecialCells;
    this.note.textContent = choices.hasCatchUp
      ? 'Whoever is far behind gets better power-ups, and more of them.'
      : 'With rubber-banding, falling far behind earns you better power-ups.';
  }

  private change(change: Partial<PartyChoices>) {
    this.onChange({ ...this.choices!, ...change });
  }
}

/** What a Party game has on the board, such as "Crates, mixed zones". */
export function describeParty(choices: BoardChoices): string {
  return capitalize(listExtras(choices).join(', ') || 'only power-ups');
}

/** What is not as usual about power-ups comes first, such as "Save 3, use 2, rubber-banding, crates". */
export function summarizeParty(choices: PartyChoices): string {
  return capitalize([...listRules(choices), ...listExtras(choices)].join(', ') || 'only power-ups');
}

/** The same, for a sentence. Empty if everything about power-ups is as usual. */
export function describePowerUpRules(choices: PartyChoices): string {
  return listRules(choices).join(', ');
}

function listExtras({ hasCrates, zones, hasSpecialCells }: BoardChoices): string[] {
  return [
    hasCrates ? 'crates' : '',
    zones === 'none' ? '' : `${ZONE_NAMES[zones].toLowerCase()} zones`,
    hasSpecialCells ? 'special cells' : '',
  ].filter(Boolean);
}

function listRules({ stackSize, usesPerTurn, hasCatchUp, hidePowerUps }: PartyChoices): string[] {
  return [
    hasCatchUp ? 'rubber-banding' : '',
    stackSize === 0 ? 'use or lose' : stackSize === 2 ? '' : `save ${stackSize}`,
    usesPerTurn === 1 ? '' : `use ${usesPerTurn} a turn`,
    hidePowerUps ? 'secret power-ups' : '',
  ].filter(Boolean);
}

const capitalize = (text: string) => text[0].toUpperCase() + text.slice(1);
