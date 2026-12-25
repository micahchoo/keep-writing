// A thread across days on one page, from the first day to the last. It is for reading: the days stand in their order, what
// was quoted looks other than one's own words, and a stretch of months without an answer is said. One press leads to the next
// answer, in today's note, and one on the name of a note leads there. Nothing is written by looking.

import { Modal, Platform } from 'obsidian';
import type { App } from 'obsidian';
import type { AcrossDays, ThreadEntry, Waits } from './across-days';
import { sayDay } from './day-words';
import { nameDialog } from './modals';
import { countOf, questionShown } from './own-words';
import type { Shown } from './own-words';
import { refusalLine } from './refusal';

export interface ThreadActs {
  /** The thread at a line of the note, or at the cursor. Null when there is none. */
  read(line: number | null, isOver: () => boolean, waits: Waits): Promise<AcrossDays | null>;
  /** The questions of the note, for whoever has the cursor in none. */
  questions(isOver: () => boolean, waits: Waits): Promise<{ question: string; line: number }[]>;
  open(entry: ThreadEntry): void;
  /** Look whether this question can be answered again. What comes back does it, after the page is closed. */
  again(entry: ThreadEntry): Promise<() => void>;
}

/** On a phone the second tap of two lands on what has just opened, and it is a tap like the first. */
const EARLY_MS = 600;
/** An answer with more words than this shows its beginning. */
const MOST_WORDS = 180;
const FEW_WORDS = 120;
const DAY_MS = 86_400_000;

/** Pure: how long nothing was written between two days, when that is a month or more. */
export function gapOf(from: string, to: string): string | null {
  const days = Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
  if (!(days >= 30)) return null;
  const months = Math.max(Math.round(days / 30.44), 1);
  const [years, rest] = [Math.floor(months / 12), months % 12];
  const say = (n: number, unit: string): string => (n ? `${n} ${unit}${n === 1 ? '' : 's'}` : '');
  return `${[say(years, 'year'), say(rest, 'month')].filter(Boolean).join(' and ')} later`;
}

/** Pure: the blocks that are shown of a long answer before it is opened; all of them when it is not much longer. */
export function beginningOf(shown: Shown[]): Shown[] {
  if (countOf(shown) <= MOST_WORDS) return shown;
  let words = 0;
  const to = shown.findIndex((s) => (words += countOf([s])) >= FEW_WORDS);
  return shown.slice(0, to + 1);
}

const TAG = { words: 'p', quote: 'blockquote', heading: 'p', code: 'pre', picture: 'p' } as const;

export class ThreadPageModal extends Modal {
  private page!: HTMLElement;
  private sub!: HTMLElement;
  private actions!: HTMLElement;
  private status!: HTMLElement;
  private readonly openedAt = Date.now();
  private isBusy = false;
  private isClosed = false;

  constructor(app: App, private readonly acts: ThreadActs) {
    super(app);
  }

  get isShowing(): boolean {
    return !this.isClosed;
  }

  override onOpen(): void {
    this.modalEl.addClass('kw-read', 'kw-thread');
    this.setTitle('A thread across days');
    nameDialog(this);
    // The key that opened this page, still held down, is not a press on it.
    this.modalEl.addEventListener('keydown', (e) => { if (e.repeat && (e.key === 'Enter' || (e.key === ' ' && e.target !== this.page))) e.preventDefault(); }, true);
    this.sub = this.contentEl.createDiv({ cls: 'kw-note', text: 'Looking through your notes…' });
    this.page = this.contentEl.createDiv({ cls: 'kw-read-page', attr: { tabindex: '0', role: 'region', 'aria-label': 'The thread' } });
    this.actions = this.contentEl.createDiv({ cls: 'kw-place-actions' });
    this.status = this.contentEl.createDiv({ cls: 'kw-left-status kw-note', attr: { role: 'status' } });
    this.page.focus();
    void this.look(null);
  }

  /** From here on it is closed. Obsidian calls `onClose` when it has faded away, some moments later. */
  override close(): void {
    this.isClosed = true;
    super.close();
  }

  override onClose(): void {
    this.isClosed = true;
    this.contentEl.empty();
  }

  /** The second click of a double click is no press. */
  private button(to: HTMLElement, text: string, press: () => void, cls = ''): HTMLButtonElement {
    const el = to.createEl('button', { text, cls, attr: { type: 'button' } });
    el.addEventListener('click', (e) => { if (e.detail < 2 && !this.isBusy && !this.isClosed && !(Platform.isMobile && Date.now() - this.openedAt < EARLY_MS)) press(); });
    return el;
  }

  private async look(line: number | null): Promise<void> {
    const isOver = (): boolean => this.isClosed;
    const waits: Waits = (read, of) => { this.sub.setText(`Obsidian is still reading your notes: ${read} of ${of}. The page comes when it is done.`); };
    this.isBusy = true;
    try {
      const thread = await this.acts.read(line, isOver, waits);
      if (this.isClosed) return;
      if (thread) {
        this.show(thread);
        return;
      }
      const questions = await this.acts.questions(isOver, waits);
      if (this.isClosed) return;
      const [only] = questions;
      if (only && questions.length === 1 && line === null) await this.look(only.line);
      else this.offer(questions);
    } catch (e) {
      this.sub.setText('');
      this.status.setText(refusalLine(e));
    } finally {
      this.isBusy = false;
    }
  }

  /** The cursor is in no question, or there is none on the screen, as in reading view. */
  private offer(questions: { question: string; line: number }[]): void {
    this.sub.setText(questions.length ? 'Which question?' : 'No question belongs to this place. Put the cursor in a question or its answer, on a line of a question bank, or in a paragraph that you were asked about.');
    if (!questions.length) this.page.hide();
    const list = this.page.createEl('ul', { cls: 'kw-thread-questions' });
    for (const { question, line } of questions) this.button(list.createEl('li'), questionShown(question), () => { list.remove(); this.page.focus(); void this.look(line); }).setAttr('dir', 'auto');
    list.querySelector('button')?.focus();
  }

  private show({ title, beginning, entries, leftOut, unread }: AcrossDays): void {
    this.setTitle(questionShown(title));
    this.titleEl.setAttr('dir', 'auto');
    const answers = entries.filter((e) => e.state === 'written').length;
    const days = entries.flatMap((e) => (e.state === 'written' && e.day ? [e.day] : []));
    const [first, last] = [days[0], days.at(-1)];
    const span = !first || !last ? '' : first === last ? ` on ${sayDay(first)}` : ` from ${sayDay(first)} to ${sayDay(last)}`;
    this.sub.setText(`${answers === 0 ? 'No answer yet' : answers === 1 ? 'One answer' : `${answers} answers`}${span}.`);
    if (beginning) this.addBeginning(beginning);
    const list = this.page.createEl('ol', { cls: 'kw-thread-days' });
    let before: ThreadEntry | null = null;
    let here: HTMLElement | null = null;
    for (const entry of entries) {
      const gap = before?.day && entry.day ? gapOf(before.day, entry.day) : null;
      const el = list.createEl('li', { cls: 'kw-thread-entry' });
      if (gap) el.createDiv({ cls: 'kw-thread-gap', text: gap });
      this.addEntry(el, entry, title);
      if (entry.isHere) here = el;
      before = entry;
    }
    if (leftOut) this.page.createDiv({ cls: 'kw-note', text: `${leftOut === 1 ? 'One question is' : `${leftOut} questions are`} in notes that Obsidian leaves out of its search, or that were clipped from the web. ${leftOut === 1 ? 'It is' : 'They are'} not shown.` });
    if (unread) this.page.createDiv({ cls: 'kw-note', text: `Obsidian has not read ${unread} of your notes yet. What stands in them is not here. Open the page again later.` });
    const next = entries.find((e) => e.isHere) ?? entries.filter((e) => e.state === 'written' && e.file).at(-1);
    if (next?.state === 'written' && next.file) this.addNext(next, title);
    // It begins where they came from. The style leaves some room above it, where the day before shows that there is more.
    if (here && here !== list.firstElementChild) here.scrollIntoView({ block: 'start' });
  }

  private addNext(entry: ThreadEntry, title: string): void {
    if (entry.question !== title) this.actions.createDiv({ cls: 'kw-note kw-thread-next', text: `You came from “${questionShown(entry.question)}”`, attr: { dir: 'auto' } });
    this.button(this.actions, 'Answer it again today', () => { void this.leave(entry); }, 'mod-cta');
  }

  private addBeginning({ shown, name, file, isGone, isHidden }: NonNullable<AcrossDays['beginning']>): void {
    const el = this.page.createDiv({ cls: 'kw-thread-beginning' });
    const said = !file ? `It began with “${name}”. That note is gone.`
      : isHidden ? `It began with “${name}”. Obsidian leaves that note out of its search, or it was clipped from the web, so it is not shown.${shown.length ? ' These words of it stand in your question.' : ''}`
        : isGone ? `It began with “${name}”. The paragraph is not there as it was${shown.length ? ', and this is a copy' : ''}.` : `It began with “${name}”.`;
    el.createDiv({ cls: 'kw-note', text: said, attr: { dir: 'auto' } });
    if (shown.length) this.addWords(el.createEl('blockquote'), shown);
  }

  private addEntry(el: HTMLElement, entry: ThreadEntry, title: string): void {
    const { day, isFileDay, file, name, question, state, due, shown, grewFrom, isHere, isCopy, isLost } = entry;
    if (isHere) el.setAttr('aria-current', 'true');
    const head = el.createDiv({ cls: 'kw-thread-head' });
    head.createSpan({ cls: 'kw-thread-day', text: day ? sayDay(day) : 'No day is known' });
    if (file) {
      const open = this.button(head, name, () => { this.close(); this.acts.open(entry); }, 'kw-thread-open');
      open.setAttrs({ 'aria-label': `Open the note ${name}`, dir: 'auto' });
    }
    if (question !== title) el.createDiv({ cls: 'kw-thread-question', text: questionShown(question), attr: { dir: 'auto' } });
    const notes = [
      isHere ? 'You came from here.' : '',
      grewFrom && grewFrom !== day ? `Asked about your answer of ${sayDay(grewFrom)}.` : grewFrom ? 'Asked about your answer of the same day.' : '',
      isFileDay ? 'The note says no day. This is the day of the file.' : '',
      isCopy ? `The answer is gone. This is the copy that a later question has of it${file ? '' : `, from “${name}”`}.` : '',
      isLost ? `The words left with a piece${file ? `, “${name}”` : ''}, and cannot be told from others there.` : '',
      state === 'let go' ? 'You let this question go.' : state === 'open' ? (due ? `Not answered yet. It comes back on ${sayDay(due)}.` : 'Not answered yet.') : '',
      state === 'written' && !shown.length && !isLost ? 'Nothing in this answer can be shown as words. Open the note to see it.' : '',
    ].filter(Boolean);
    if (notes.length) el.createDiv({ cls: 'kw-note', text: notes.join(' '), attr: { dir: 'auto' } });
    this.addWords(el, shown);
  }

  private addWords(to: HTMLElement, shown: Shown[]): void {
    const add = (blocks: Shown[]): HTMLElement[] => blocks.map(({ is, text }) =>
      to.createEl(TAG[is], { cls: `kw-thread-${is}`, text: is === 'picture' ? `Picture: ${text}` : text, attr: { dir: 'auto' } }));
    const first = beginningOf(shown);
    add(first);
    const rest = shown.slice(first.length);
    if (!rest.length) return;
    const more = this.button(to, `Show the rest (${countOf(rest)} words)`, () => {
      more.remove();
      const [next] = add(rest);
      // The button is gone, and the focus with it. It goes to the words that came.
      next?.setAttr('tabindex', '-1');
      next?.focus({ preventScroll: true });
    }, 'kw-thread-more');
  }

  private async leave(entry: ThreadEntry): Promise<void> {
    this.isBusy = true;
    this.status.setText('');
    try {
      const act = await this.acts.again(entry);
      if (this.isClosed) return;
      this.close();
      act();
    } catch (e) {
      this.status.setText(refusalLine(e));
      this.status.scrollIntoView({ block: 'nearest' });
    } finally {
      this.isBusy = false;
    }
  }
}
