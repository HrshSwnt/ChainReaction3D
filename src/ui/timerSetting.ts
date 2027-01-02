import { TURN_LENGTHS } from '../app/settings';
import { TIME_UP_RULES } from '../game/timeUp';
import type { TimeUpRule } from '../game/timeUp';
import { createElement, query } from './dom';
import { helpMark } from './helpMark';

export interface TimerOptions {
  turnSeconds: number;
  timeUp: TimeUpRule;
}

const RULE_LABELS: Record<TimeUpRule, string> = {
  ai: 'AI moves',
  skip: 'Skip turn',
  next: 'Next player moves',
};

const RULE_TEXT: Record<TimeUpRule, string> = {
  ai: 'then the AI moves',
  skip: 'then the turn is skipped',
  next: 'then the next player moves for you',
};

/** One row with the turn length and what happens when it runs out. */
export class TimerSetting {
  readonly element = createElement(`
    <div class="select-row" role="group" aria-label="Turn Timer">
      <span>Turn Timer${helpMark('timer', 'Turn Timer')}</span>
      <select class="turn-length" aria-label="Turn length"></select>
      <select class="time-up" aria-label="When time runs out"></select>
    </div>
  `);
  private readonly length = query<HTMLSelectElement>(this.element, '.turn-length');
  private readonly rule = query<HTMLSelectElement>(this.element, '.time-up');

  constructor(onChange: (options: TimerOptions) => void) {
    this.length.append(
      ...TURN_LENGTHS.map((seconds) => new Option(seconds ? `${seconds}s` : 'Off', String(seconds))),
    );
    this.rule.append(...TIME_UP_RULES.map((rule) => new Option(RULE_LABELS[rule], rule)));
    this.element.addEventListener('change', () => {
      const options = {
        turnSeconds: Number(this.length.value),
        timeUp: this.rule.value as TimeUpRule,
      };
      this.update(options);
      onChange(options);
    });
  }

  update({ turnSeconds, timeUp }: TimerOptions) {
    this.length.value = String(turnSeconds);
    this.rule.value = timeUp;
    this.rule.disabled = turnSeconds === 0;
  }
}

export function describeTimer({ turnSeconds, timeUp }: TimerOptions): string {
  return turnSeconds ? `${turnSeconds} seconds a turn, ${RULE_TEXT[timeUp]}` : 'no time limit';
}
