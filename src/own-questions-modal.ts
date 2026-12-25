// The list of questions that somebody asked themselves in old daily notes. A press on one asks it now; beside it, one button
// keeps it for a draw and one says that it is not wanted. Without a press nothing is written.

import type { App } from 'obsidian';
import { OwnQuestions } from './own-questions';
import type { FoundQuestion, OwnRules } from './own-questions';
import { QuestionList } from './question-list';
import type { Label, Row } from './question-list';

type Is = 'found' | 'kept' | 'refused';

export interface OwnQuestionsActs {
  rules(): Promise<OwnRules>;
  /** Why this one cannot be taken now, or null. */
  refuses(found: FoundQuestion): Promise<string | null>;
  /** Ask it in today's note. The list is closed by then. */
  ask(found: FoundQuestion): void;
  keep(found: FoundQuestion): Promise<{ paused: boolean }>;
  unkeep(found: FoundQuestion): Promise<void>;
  /** Offer it no more, or again. */
  refuse(found: FoundQuestion, isRefused: boolean): Promise<void>;
  draw(): void;
}

export class OwnQuestionsModal extends QuestionList<FoundQuestion, Is> {
  protected readonly source: OwnQuestions;

  constructor(app: App, /** The bank that kept questions go to, as a person reads it. */ private readonly bank: string, private readonly acts: OwnQuestionsActs) {
    super(app, {
      cls: 'kw-own',
      title: 'Questions you asked yourself',
      lead: 'From your old daily notes, in no order. Press a question to answer it today. The old note is not changed.',
      search: 'Search the questions you asked yourself',
      none: 'No question to yourself was found in your old daily notes, or you have been through them all.',
      noneHere: 'No question to yourself has these words.',
    }, 'found', () => { acts.draw(); });
    this.source = new OwnQuestions(app, () => acts.rules(), () => { this.draw(); });
  }

  protected override noteOf({ item, is }: Row<FoundQuestion, Is>): string {
    const { basename } = item.file;
    if (is === 'found') return [basename, item.about && `“${item.about}”`].filter(Boolean).join(' · ');
    return `${is === 'kept' ? `Kept in ${this.bank}` : 'Not offered any more'} · ${basename}`;
  }

  protected override labelsOf({ is }: Row<FoundQuestion, Is>): Label[] {
    return [
      { text: is === 'kept' ? 'Take it back' : 'Keep for later', can: is !== 'refused' },
      { text: is === 'refused' ? 'Put it back' : 'Not this one', can: is !== 'kept' },
    ];
  }

  protected override canTake({ is }: Row<FoundQuestion, Is>): boolean {
    return is === 'found';
  }

  protected override refuses(found: FoundQuestion): Promise<string | null> {
    return this.acts.refuses(found);
  }

  protected override take(found: FoundQuestion): void {
    this.acts.ask(found);
  }

  protected override async act({ item, is }: Row<FoundQuestion, Is>, n: number): Promise<{ is: Is; said: string }> {
    if (n === 1) {
      const isRefused = is !== 'refused';
      await this.acts.refuse(item, isRefused);
      return isRefused ? { is: 'refused', said: 'You will not see this question here again.' } : { is: 'found', said: 'The question is offered again.' };
    }
    if (is === 'kept') {
      await this.acts.unkeep(item);
      return { is: 'found', said: `The question is not in ${this.bank} any more.` };
    }
    const { paused } = await this.acts.keep(item);
    return { is: 'kept', said: paused ? `Kept. But ${this.bank} is paused in the settings, so no draw asks it until you change that.` : 'Kept for a draw, or for a new day.' };
  }
}
