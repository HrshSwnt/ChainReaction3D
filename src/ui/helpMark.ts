import type { OptionCard } from '../app/helpCards';
import { icon } from './icons/icons';

/**
 * A small question mark beside an option. Tapping it opens the help card about it. The word
 * joiner in front keeps it from ending up on a line of its own.
 */
export function helpMark(card: OptionCard, label: string): string {
  return `&NoBreak;<button type="button" class="help-mark" data-help="${card}" aria-label="Help: ${label}">${icon('help')}</button>`;
}
