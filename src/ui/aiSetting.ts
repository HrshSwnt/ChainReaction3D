import type { EngineId } from '../engines/engine';
import { DIFFICULTIES } from '../game/difficulty';
import type { Difficulty } from '../game/difficulty';
import { ChoiceGroup } from './choiceGroup';
import { createElement, query } from './dom';

export interface AIOptions {
  aiCount: number;
  /** The same for every AI player. */
  difficulty: Difficulty;
}

const LABELS: Record<Difficulty, string> = {
  veryEasy: 'Very easy',
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
  veryHard: 'Very hard',
  grandmaster: 'Grandmaster',
};

/** How many AI players there are, with how well they play on the same line as the label. */
export class AISetting {
  readonly element: HTMLElement;
  private readonly count: ChoiceGroup;
  private readonly difficulty = createElement(
    '<select aria-label="AI Difficulty"></select>',
  ) as HTMLSelectElement;
  private readonly grandmaster: HTMLOptionElement;
  private options: AIOptions = { aiCount: 0, difficulty: 'medium' };

  constructor(counts: readonly number[], onChange: (options: AIOptions) => void) {
    const change = (options: Partial<AIOptions>) => onChange({ ...this.options, ...options });
    this.count = new ChoiceGroup('AI Players', counts, (aiCount) => change({ aiCount }), String, 'ai');
    this.element = this.count.element;
    const row = createElement('<span class="label-choice"></span>');
    row.append(this.difficulty);
    query(this.element, '.setting-label').append(row);
    this.difficulty.append(...DIFFICULTIES.map((id) => new Option(LABELS[id], id)));
    this.grandmaster = query(this.difficulty, '[value="grandmaster"]');
    this.difficulty.addEventListener('change', () =>
      change({ difficulty: this.difficulty.value as Difficulty }),
    );
  }

  /** Grandmasters need an engine in WebAssembly. */
  setEngine(id: EngineId) {
    this.grandmaster.disabled = id === 'typescript';
    this.grandmaster.text = LABELS.grandmaster + (id === 'typescript' ? ' (WASM only)' : '');
  }

  /** Disables any number of AI players above `maxCount`. */
  update({ aiCount, difficulty }: AIOptions, maxCount: number) {
    this.options = { aiCount, difficulty };
    this.count.update(aiCount, (count) => count <= maxCount);
    this.difficulty.value = difficulty;
    this.difficulty.disabled = aiCount === 0;
  }
}

export function describeAIs({ aiCount, difficulty }: AIOptions): string {
  if (aiCount === 0) return 'no AI players';
  return `${aiCount} ${LABELS[difficulty].toLowerCase()} AI player${aiCount === 1 ? '' : 's'}`;
}
