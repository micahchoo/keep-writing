// Every offer the Interview makes is a modal: shown, chosen from, gone.
//
// One generic chooser serves all three offers — the sources a draw found, the
// questions bonsai composed about a paragraph, the Follow-ups on an answer —
// because all three are the same act: pick one of these, or press Escape.
//
// This replaced two ItemViews on 2026-09-17. A pane had to hold every offer as
// state so it could redraw it, gate every redraw on a signature so an event
// that changed nothing could not empty `contentEl` between a mousedown and a
// mouseup, and drop a model reply that landed after the owner had moved on.
// A modal holds its own offer for as long as it is open and then goes away, so
// none of those three problems exists here.

import { Modal, Setting, SuggestModal } from 'obsidian';
import type { App } from 'obsidian';
import { NO_REGISTER, askedIn } from './bank';
import type { BankQuestion } from './bank';
import { matchShelf } from './interview';
import type { Shelved } from './interview';

/** One row: what it says, what it is worth, and what picking it means. */
export interface Choice<T> {
  value: T;
  /** The line the owner reads. */
  title: string;
  /** The quieter line under it: a register, a date, where it was written. */
  note?: string;
  /** Shown whatever the owner types: a way out of the list, not a member of it. */
  sticky?: boolean;
}

/** Lines around a list: what it is about, above it, and what becomes of it, below. */
export interface Around {
  head?: string[];
  foot?: string;
}

/**
 * Pick one of these, or press Escape. Escape is the only "no" the interview
 * needs: before this, refusing a drawn source meant a `skipped` set that lived
 * as long as the pane did, because the draw handed over one source at a time.
 * Several at once makes the refusal free.
 */
export class ChoiceModal<T> extends SuggestModal<Choice<T>> {
  constructor(
    app: App,
    private choices: Choice<T>[],
    placeholder: string,
    private picked: (value: T) => void,
    private around: Around = {},
  ) {
    super(app);
    this.setPlaceholder(placeholder);
  }

  /** Obsidian has no word for this. */
  onScreen = false;

  override onClose(): void {
    super.onClose();
    this.onScreen = false;
  }

  override onOpen(): void {
    void super.onOpen();
    this.onScreen = true;
    const { head = [], foot } = this.around;
    const above = createDiv({ cls: 'kw-around' });
    for (const text of head) above.createDiv({ text });
    if (head.length) this.resultContainerEl.before(above);
    if (foot) this.resultContainerEl.after(createDiv({ text: foot, cls: 'kw-around' }));
  }

  /** The Enter that opened this list, still held down, is not a choice from it, nor is the second click of a double click. */
  override selectSuggestion(choice: Choice<T>, evt: MouseEvent | KeyboardEvent): void {
    if ('repeat' in evt ? evt.repeat : evt.detail > 1) return;
    super.selectSuggestion(choice, evt);
  }

  getSuggestions(query: string): Choice<T>[] {
    const q = query.toLowerCase().trim();
    if (!q) return this.choices;
    return this.choices.filter((c) => c.sticky || c.title.toLowerCase().includes(q));
  }

  /**
   * `el` IS the `.suggestion-item`, which Obsidian keeps to one ellipsised
   * line. A question is a sentence and a drawn paragraph is several, so the
   * class goes on the row itself and `styles.css` lets it wrap. Scoped to our
   * rows: every other suggester in Obsidian stays one line, as it should.
   */
  renderSuggestion(choice: Choice<T>, el: HTMLElement): void {
    renderChoice(choice, el);
  }

  onChooseSuggestion(choice: Choice<T>): void {
    this.picked(choice.value);
  }
}

function renderChoice<T>(choice: Choice<T>, el: HTMLElement): void {
  el.addClass('kw-choice');
  el.createDiv({ text: choice.title, cls: 'kw-choice-title' });
  if (choice.note) el.createDiv({ text: choice.note, cls: 'kw-note' });
}

/** What Ask my own hands back: a question off the shelf, or the words for a new one. */
export type OwnPick = { kind: 'shelf'; question: BankQuestion } | { kind: 'new' | 'later'; words: string } | { kind: 'notes' };

/** Before anything is typed. Somebody who is about to write a question may have written it already. */
const NOTES_ROW: Choice<OwnPick> = { value: { kind: 'notes' }, title: 'Questions you asked yourself…', note: 'from your old daily notes, in your own words' };

/** Rows shown at once; the last two are kept for a question that is new. */
const SHELF_ROWS = 50;

/**
 * Ask my own (CONTEXT.md): search every Bank question, or, when nothing fits,
 * make the words typed a new one. New question stands after the matches whenever
 * anything is typed, so it is there even when a match is close but not right; and
 * after it the same for another day.
 */
export class AskOwnModal extends SuggestModal<Choice<OwnPick>> {
  constructor(
    app: App,
    private shelf: Shelved[],
    private customPath: string,
    private picked: (pick: OwnPick) => void,
  ) {
    super(app);
    this.limit = SHELF_ROWS;
    this.setPlaceholder('Search the question banks, or type a new question');
  }

  getSuggestions(query: string): Choice<OwnPick>[] {
    const words = query.replace(/\s+/g, ' ').trim();
    const rows: Choice<OwnPick>[] = matchShelf(this.shelf, words)
      .slice(0, words ? SHELF_ROWS - 2 : SHELF_ROWS - 1)
      .map(shelvedChoice);
    if (!words) rows.unshift(NOTES_ROW);
    else rows.push({ value: { kind: 'new', words }, title: `New question: ${words}`, note: `kept in ${this.customPath}` }, { value: { kind: 'later', words }, title: `On another day: ${words}`, note: 'you pick the day, and go on writing' });
    return rows;
  }

  renderSuggestion(choice: Choice<OwnPick>, el: HTMLElement): void {
    renderChoice(choice, el);
  }

  onChooseSuggestion(choice: Choice<OwnPick>): void {
    this.picked(choice.value);
  }
}

function shelvedChoice({ question, answeredIn }: Shelved): Choice<OwnPick> {
  const note = [question.register, question.bankPath.replace(/\.md$/, '')].filter((part) => part !== NO_REGISTER);
  if (question.origin) note.unshift(askedIn(question));
  if (answeredIn) note.push(`answered in ${answeredIn}`);
  return { value: { kind: 'shelf', question }, title: question.text, note: note.join(' · ') };
}

/**
 * An offer with a paragraph of copy and two buttons. The only thing in the
 * plugin that asks before writing, because it is the only thing that writes
 * more than one note at a time and does it into a vault that is not this
 * one's owner's.
 *
 * Closing it any other way — Escape, the X — is the "no" and runs nothing.
 */
export class OfferModal extends Modal {
  private confirmed = false;

  constructor(
    app: App,
    private copy: { title: string; body: string[]; confirm: string; dismiss: string },
    private onConfirm: () => void,
    private onDismiss: () => void,
  ) {
    super(app);
  }

  override onOpen(): void {
    this.titleEl.setText(this.copy.title);
    for (const line of this.copy.body) this.contentEl.createEl('p', { text: line });
    new Setting(this.contentEl)
      .addButton((b) =>
        b
          .setButtonText(this.copy.confirm)
          .setCta()
          .onClick(() => {
            this.confirmed = true;
            this.close();
            this.onConfirm();
          }),
      )
      .addButton((b) => b.setButtonText(this.copy.dismiss).onClick(() => this.close()));
  }

  override onClose(): void {
    this.contentEl.empty();
    if (!this.confirmed) this.onDismiss();
  }
}

/**
 * Tell a screen reader that this is a dialog, and which: Obsidian gives a Modal neither a role nor a name. And keep the Tab
 * key in it: from the last button the focus went to the note behind, where nobody could see it.
 */
export function nameDialog({ modalEl, titleEl }: Modal): void {
  titleEl.id ||= `kw-dialog-${++named}`;
  modalEl.setAttrs({ role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleEl.id });
  modalEl.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || e.ctrlKey || e.metaKey || e.altKey) return;
    const stops = Array.from(modalEl.querySelectorAll<HTMLElement>('button, input, textarea, select, a[href], [tabindex]')).filter((el) => el.tabIndex >= 0 && !el.hasAttribute('disabled') && el.isShown());
    const at = modalEl.doc.activeElement;
    const [first, last] = [stops[0], stops.at(-1)];
    if (at !== (e.shiftKey ? first : last) && stops.some((el) => el === at)) return;
    e.preventDefault();
    (e.shiftKey ? last : first)?.focus();
  });
}

let named = 0;

/** Show a chooser. Nothing to choose from is said once and nothing opens. */
export function choose<T>(
  app: App,
  choices: Choice<T>[],
  placeholder: string,
  picked: (value: T) => void,
  around?: Around,
): ChoiceModal<T> {
  const list = new ChoiceModal(app, choices, placeholder, picked, around);
  list.open();
  return list;
}
