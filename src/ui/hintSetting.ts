import { HINTS_FOR, HINT_LIMITS } from '../app/settings';
import type { GameOptions, HintLimit, HintsFor } from '../app/settings';
import { createElement, query } from './dom';
import { helpMark } from './helpMark';

export type HintOptions = Pick<GameOptions, 'hintLimit' | 'hintsFor'>;

const DEFAULT_LIMIT: HintLimit = 3;

const GROUP_NAMES: Record<HintsFor, string> = {
  all: 'For everyone',
  behind: 'For players behind in the score',
};

/** A switch for hints and, while they are on, how many there are per game and for whom. */
export class HintSetting {
  readonly element = createElement(`
    <div class="select-row toggle hint-setting" role="group" aria-label="Hints">
      <span>Hints${helpMark('hints', 'Hints')}</span>
      <select aria-label="Hints per game"></select>
      <input type="checkbox" role="switch" aria-label="Hints" />
    </div>
  `);
  private readonly choice = query<HTMLSelectElement>(this.element, 'select');
  private readonly toggle = query<HTMLInputElement>(this.element, 'input');
  private options: HintOptions = { hintLimit: 0, hintsFor: 'all' };
  /** What to go back to when they are turned on again. */
  private lastLimit: HintLimit = DEFAULT_LIMIT;

  constructor(onChange: (options: HintOptions) => void) {
    const limits = HINT_LIMITS.filter((limit) => limit !== 0);
    const choices = HINTS_FOR.flatMap((hintsFor) =>
      limits.map((hintLimit): HintOptions => ({ hintLimit, hintsFor })),
    );
    for (const hintsFor of HINTS_FOR) {
      const group = document.createElement('optgroup');
      group.label = GROUP_NAMES[hintsFor];
      const inGroup = choices.filter((choice) => choice.hintsFor === hintsFor);
      group.append(...inGroup.map((choice) => new Option(formatChoice(choice), getKey(choice))));
      this.choice.append(group);
    }
    this.element.addEventListener('change', (event) => {
      const chosen = choices.find((choice) => getKey(choice) === this.choice.value)!;
      const hintLimit = this.toggle.checked ? this.lastLimit : 0;
      const isToggle = event.target === this.toggle;
      const options = isToggle ? { ...this.options, hintLimit } : chosen;
      // Stays as it was until it really changes, because that may have to be confirmed.
      this.update(this.options);
      onChange(options);
    });
  }

  update({ hintLimit, hintsFor }: HintOptions) {
    this.options = { hintLimit, hintsFor };
    if (hintLimit !== 0) this.lastLimit = hintLimit;
    this.toggle.checked = hintLimit !== 0;
    this.choice.hidden = hintLimit === 0;
    this.choice.value = getKey({ hintLimit: this.lastLimit, hintsFor });
  }
}

/** With a comma in front, or an empty text without hints. */
export function describeHints({ hintLimit, hintsFor }: HintOptions): string {
  if (hintLimit === 0) return '';
  const hints = hintLimit === 'unlimited' ? 'unlimited hints' : `${hintLimit} hints each`;
  return `, ${hints}${hintsFor === 'behind' ? ' for players who are behind' : ''}`;
}

function getKey({ hintLimit, hintsFor }: HintOptions): string {
  return `${hintLimit} ${hintsFor}`;
}

function formatChoice({ hintLimit, hintsFor }: HintOptions): string {
  const isForAll = hintsFor === 'all';
  if (hintLimit === 'unlimited') return isForAll ? 'Unlimited' : 'Unlimited if behind';
  return `${hintLimit} ${isForAll ? 'each' : 'if behind'}`;
}
