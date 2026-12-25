// "On which day?" Three days to pick from, or any day in plain words. The row says which day it is before it is picked.

import { Platform } from 'obsidian';
import type { App } from 'obsidian';
import { dayFrom, sayDay } from './day-words';
import { ChoiceModal } from './modals';
import type { Choice } from './modals';
import { endPress } from './one-press';

/** Null: the question does not come back by itself. */
type Pick = string | null;

const OFFERED = ['Tomorrow', 'In a week', 'In a month'];

/** Pure: the rows for what is typed. `set` is the day that the question has now. */
export function dayRows(typed: string, today: string, set: Pick): Choice<Pick>[] {
  const words = typed.trim().toLowerCase();
  const offered = OFFERED.filter((o) => o.toLowerCase().includes(words)).map((title): Choice<Pick> => {
    const value = dayFrom(title, today) ?? today;
    return { value, title, note: sayDay(value) };
  });
  const day = words ? dayFrom(words, today) : null;
  const said: Choice<Pick>[] = day !== null && !offered.some((o) => o.value === day) ? [{ value: day, title: sayDay(day), note: 'the day you typed' }] : [];
  const none: Choice<Pick>[] = set === null || words ? [] : [{ value: null, title: 'On no day', note: `it was to come back on ${sayDay(set)}` }];
  return [...said, ...offered, ...none];
}

const EARLY_MS = 600;

export class DayModal extends ChoiceModal<Pick> {
  private readonly madeAt = Date.now();

  constructor(app: App, question: string, private readonly today: string, private readonly set: Pick, picked: (day: Pick) => void) {
    super(app, [], 'Or type a day: in 3 weeks, 12 march', picked, { head: [question] });
    this.emptyStateText = 'This is no day that is still to come. Try “in 3 weeks”, “monday” or “12 march”.';
  }

  /**
   * On a phone the second tap of two is a tap like the first, and lands on what has just opened. The Enter that picks a day
   * goes back to the note while it is still held, and cut the question there in pieces; a second quick Enter did the same.
   */
  override selectSuggestion(choice: Choice<Pick>, evt: MouseEvent | KeyboardEvent): void {
    if (Platform.isMobile && Date.now() - this.madeAt < EARLY_MS) return;
    super.selectSuggestion(choice, evt);
    if (!('repeat' in evt && evt.repeat)) endPress(this.app, undefined, { enter: true });
  }

  override getSuggestions(query: string): Choice<Pick>[] {
    return dayRows(query, this.today, this.set);
  }
}
