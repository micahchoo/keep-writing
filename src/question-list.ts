// A list of questions to choose from, in a dialog: three at a time, "Show three more", and a search through all of them.
// left-open-modal.ts shows the ones that were left open in it, and own-questions-modal.ts the ones that somebody asked
// themselves in an old note.
//
// It does not say how many there are. A row that is on the screen stays where it is until the list closes, whatever becomes
// of its question meanwhile: a finger may be on its way to the row below. It then says what became of it.

import { Modal, Platform, debounce } from 'obsidian';
import type { App } from 'obsidian';
import { nameDialog } from './modals';
import { questionShown } from './own-words';
import { refusalLine } from './refusal';

/** As many as a draw shows: the owner is choosing, not shopping. */
const PAGE = 3;
/** Somebody who searches knows what they look for, and reads more rows. */
const FOUND_PAGE = 10;
/** What has just changed under a finger was not what the finger was on its way to. */
const SETTLE_MS = 600;
/** Rows come all at once; after this long, one after the other as they are found. */
const PATIENCE_MS = 400;
const SEARCH_MS = 60;
const TOLD_MS = 6000;

/** Where the rows come from. They are read as they are asked for, and `rows` only grows at its end while nothing changes. */
export interface Rows<T> {
  readonly rows: readonly T[];
  /** Whether every note is read. */
  readonly isAll: boolean;
  /** Whether the rows are what the notes say, and nothing is under way. */
  readonly isSettled: boolean;
  /** Read until this many are found, or all there are. */
  want(count: number): void;
  stop(): void;
}

/** What one list says that another does not. */
export interface ListWords {
  /** A class of its own, for the dialog. */
  cls: string;
  title: string;
  lead: string;
  /** What a screen reader calls the search. */
  search: string;
  none: string;
  noneHere: string;
}

export interface Row<T, S extends string> {
  item: T;
  is: S;
  question: HTMLElement;
  note: HTMLElement;
  acts: HTMLButtonElement[];
  /** An act of ours is being written. */
  isBusy: boolean;
  /** When a button got another meaning; on a phone also when the row came, because the dialog is still on its way up then. */
  changedAt: number;
}

/** What a button beside a question says now, and whether it does something. */
export interface Label {
  text: string;
  can: boolean;
}

export interface Listed {
  key: string;
  question: string;
  file: { basename: string };
  about: string;
}

/** Each row's second line has an id of its own in the window. */
let nth = 0;

const plainly = (text: string): string => text.normalize('NFKD').replace(/\p{Mn}/gu, '').toLowerCase();

/** Pure: whether a row holds every word that was typed: in the question, the note's name or the words around it. */
export function holdsWords(item: Omit<Listed, 'key'>, query: string): boolean {
  const text = plainly(`${item.question} ${item.file.basename} ${item.about}`);
  return plainly(query).split(/\s+/).filter(Boolean).every((w) => text.includes(w));
}

export abstract class QuestionList<T extends Listed, S extends string> extends Modal {
  protected abstract readonly source: Rows<T>;
  private rows: Row<T, S>[] = [];
  private query = '';
  private shown = PAGE;
  private head!: HTMLElement;
  private search!: HTMLInputElement;
  private list!: HTMLElement;
  private more!: HTMLButtonElement;
  private status!: HTMLElement;
  private none!: HTMLElement;
  private openedAt = 0;
  private filledAt = 0;
  private isClosed = false;
  /** The focus is ours to place once, and not when the person has pressed something by then. */
  private isUsed = false;
  /** What came of a press stays to be read for a while. */
  private toldAt = 0;

  constructor(app: App, private readonly words: ListWords, /** What a row is when it comes. */ private readonly first: S, private readonly goDraw: () => void) {
    super(app);
  }

  /** The line under a question: where it stands, or what became of it. */
  protected abstract noteOf(row: Row<T, S>): string;
  /** The buttons beside it, always as many. */
  protected abstract labelsOf(row: Row<T, S>): Label[];
  /** Whether a press on the question does what the list is for. */
  protected abstract canTake(row: Row<T, S>): boolean;
  /** Why the question cannot be taken now, or null. */
  protected abstract refuses(item: T): Promise<string | null>;
  /** It is taken. The list is closed by then. */
  protected abstract take(item: T): void;
  /** Button `n` was pressed: do it, and return what the row is now, and what to say. */
  protected abstract act(row: Row<T, S>, n: number): Promise<{ is: S; said: string }>;
  /** Bring a row up to what the notes say. */
  protected follow(_row: Row<T, S>): void {}
  /** An act of ours, or a refusal, was about this row. */
  protected looked(_item: T): void {}

  override onOpen(): void {
    this.openedAt = Date.now();
    this.modalEl.addClasses(['kw-left', this.words.cls]);
    this.setTitle(this.words.title);
    nameDialog(this);
    const { contentEl } = this;
    // The key that opened this list, still held down, is not a press in it.
    this.modalEl.addEventListener('keydown', (e) => { this.isUsed ||= !e.repeat; this.onKey(e); }, true);
    this.modalEl.addEventListener('pointerdown', () => { this.isUsed = true; }, true);
    this.head = contentEl.createDiv({ cls: 'kw-note', text: this.words.lead });
    this.search = contentEl.createEl('input', { cls: 'kw-left-search', type: 'search', placeholder: 'Search all of them', attr: { 'aria-label': this.words.search, enterkeyhint: 'search' } });
    const find = debounce(() => { this.find(this.search.value); }, SEARCH_MS, true);
    this.search.addEventListener('input', () => { find(); });
    this.list = contentEl.createEl('ul', { cls: 'kw-left-list', attr: { 'aria-label': this.words.title } });
    this.more = contentEl.createEl('button', { cls: 'kw-left-more' });
    this.more.addEventListener('click', (e) => { this.showMore(e); });
    this.more.hide();
    this.status = contentEl.createDiv({ cls: 'kw-left-status kw-note', attr: { role: 'status', tabindex: '-1' } });
    this.none = contentEl.createDiv({ cls: 'kw-left-none' });
    this.none.createEl('button', { text: 'Draw a question', cls: 'mod-cta' }).addEventListener('click', () => { this.close(); this.goDraw(); }, { once: true });
    this.none.hide();
    // Until there is a row, the focus waits here, and not in the search, where Obsidian puts it: on a phone that brings
    // up the keyboard.
    this.search.tabIndex = -1;
    this.status.focus();
    this.source.want(this.shown + 1);
    window.setTimeout(() => { this.draw(); }, PATIENCE_MS);
  }

  get isShowing(): boolean {
    return !this.isClosed;
  }

  /** From here on it is closed. Obsidian calls `onClose` when it has faded away, some moments later. */
  override close(): void {
    this.isClosed = true;
    super.close();
  }

  override onClose(): void {
    this.isClosed = true;
    this.source.stop();
    this.contentEl.empty();
  }

  // -------------------------------------------------------------------------

  private matches(): T[] {
    return this.source.rows.filter((item) => !this.query || holdsWords(item, this.query));
  }

  private find(query: string): void {
    const words = query.trim();
    if (this.isClosed || words === this.query) return;
    this.query = words;
    this.toldAt = 0;
    this.shown = words ? FOUND_PAGE : PAGE;
    this.rows = [];
    this.list.empty();
    this.filledAt = 0;
    this.source.want(words ? Infinity : this.shown + 1);
    this.draw();
  }

  private showMore(press: MouseEvent): void {
    // The button is where a row was a moment ago, or will be.
    if (press.detail > 1 || Date.now() - this.filledAt < SETTLE_MS) return;
    const from = this.rows.length;
    this.shown = from + (this.query ? FOUND_PAGE : PAGE);
    if (!this.query) this.source.want(this.shown + 1);
    this.draw();
    // The button moved down: the focus goes on to the first of what came.
    this.rows[from]?.question.focus();
  }

  /** What is on the screen, brought up to what the notes say. Rows are put below others, never between them. */
  protected draw(): void {
    if (this.isClosed) return;
    const { isSettled } = this.source;
    const late = Date.now() - this.openedAt >= PATIENCE_MS;
    const now = this.matches();
    if (isSettled) for (const row of this.rows) this.follow(row);
    const has = new Set(this.rows.map((r) => r.item.key));
    const others = now.filter((item) => !has.has(item.key));
    const room = this.shown - this.rows.length;
    if (isSettled || late || others.length >= room) {
      const come = others.splice(0, Math.max(0, room));
      for (const item of come) this.rows.push(this.makeRow(item));
      if (come.length) this.filledAt = Date.now();
    }
    const isFull = this.rows.length >= this.shown;
    this.more.toggle(isFull && others.length > 0);
    this.more.setText(this.query ? 'Show more' : 'Show three more');
    this.say(isSettled, now.length);
    this.placeFocus();
  }

  /** On the first question, for somebody who has not begun to do anything yet; and never on nothing. */
  private placeFocus(): void {
    const at = this.contentEl.doc.activeElement;
    const isLost = !this.modalEl.contains(at) || (at?.instanceOf(HTMLElement) === true && !at.isShown());
    const first = this.rows[0]?.question ?? this.none.querySelector<HTMLElement>('button');
    if (first?.isShown()) {
      if (isLost || at === this.status || !this.isUsed) first.focus({ preventScroll: true });
      // From now on it is theirs: a screen reader moves it without a key.
      this.isUsed = true;
      this.search.tabIndex = 0;
    } else if (isLost) this.status.focus();
  }

  private tell(text: string): void {
    this.toldAt = Date.now();
    this.status.setText(text);
  }

  private say(isSettled: boolean, count: number): void {
    const isNone = isSettled && !this.query && this.rows.length === 0 && count === 0;
    this.none.toggle(isNone);
    this.search.toggle(!isNone);
    this.head.toggle(!isNone);
    const text = isNone ? this.words.none
      : !isSettled ? (Date.now() - this.openedAt >= PATIENCE_MS && (this.query || this.rows.length < this.shown) ? 'Your daily notes are being read…' : '')
        : this.query && this.rows.length === 0 ? this.words.noneHere
          : this.source.isAll && !this.more.isShown() ? (this.query ? 'That is every one with these words.' : 'That is all of them.') : '';
    if (this.status.getText() !== text && Date.now() - this.toldAt > TOLD_MS) this.status.setText(text);
  }

  private makeRow(item: T): Row<T, S> {
    const el = this.list.createEl('li', { cls: 'kw-left-row' });
    const question = el.createEl('button', { cls: 'kw-left-ask' });
    question.createSpan({ cls: 'kw-left-question', text: questionShown(item.question), attr: { dir: 'auto' } });
    // Its name is the question and stays so; what became of it is read after that.
    const note = question.createSpan({ cls: 'kw-note', attr: { dir: 'auto', id: `kw-left-${++nth}` } });
    question.setAttrs({ 'aria-label': questionShown(item.question), 'aria-describedby': note.id });
    const row: Row<T, S> = { item, is: this.first, question, note, acts: [], isBusy: false, changedAt: Platform.isMobile ? Date.now() : 0 };
    question.addEventListener('click', (e) => { void this.taken(row, e); });
    row.acts = this.labelsOf(row).map((_, n) => {
      const act = el.createEl('button', { cls: 'kw-left-act' });
      act.addEventListener('click', (e) => { void this.acted(row, n, e); });
      return act;
    });
    this.write(row);
    return row;
  }

  /** What a row says. Its height stays, so that nothing below it moves. */
  protected write(row: Row<T, S>): void {
    const { item, question, note, acts } = row;
    const isOpen = this.canTake(row);
    if (!isOpen) question.style.minHeight = `${question.offsetHeight}px`;
    note.setText(this.noteOf(row));
    question.toggleClass('kw-left-over', !isOpen);
    question.setAttr('aria-disabled', String(!isOpen));
    for (const [n, { text, can }] of this.labelsOf(row).entries()) {
      const act = acts[n];
      if (!act) continue;
      act.setText(text);
      act.setAttr('aria-label', `${text}: ${questionShown(item.question)}`);
      // It goes out of sight, and the focus would go with it.
      if (!can && act.doc.activeElement === act) question.focus();
      act.setAttr('aria-disabled', String(!can));
    }
  }

  // -------------------------------------------------------------------------

  private isPress(row: Row<T, S>, press: MouseEvent): boolean {
    return !this.isClosed && !row.isBusy && press.detail <= 1 && Date.now() - row.changedAt >= SETTLE_MS;
  }

  private async taken(row: Row<T, S>, press: MouseEvent): Promise<void> {
    if (!this.isPress(row, press) || !this.canTake(row)) return;
    row.isBusy = true;
    const refused = await this.refuses(row.item).catch(refusalLine);
    row.isBusy = false;
    if (this.isClosed) return;
    if (refused) {
      this.tell(refused);
      this.looked(row.item);
      return;
    }
    this.close();
    this.take(row.item);
  }

  private async acted(row: Row<T, S>, n: number, press: MouseEvent): Promise<void> {
    if (!this.isPress(row, press) || !this.labelsOf(row)[n]?.can) return;
    row.isBusy = true;
    try {
      const { is, said } = await this.act(row, n);
      row.is = is;
      row.changedAt = Date.now();
      if (!this.isClosed) {
        this.write(row);
        this.tell(said);
      }
    } catch (e) {
      if (!this.isClosed) this.tell(refusalLine(e));
    } finally {
      row.isBusy = false;
      this.looked(row.item);
    }
  }

  private onKey(e: KeyboardEvent): void {
    if (e.repeat && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      return;
    }
    if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const stops = [this.search, ...this.rows.map((r) => r.question), this.more].filter((el) => el.isShown());
      const at = this.contentEl.doc.activeElement;
      // From the button beside a question, one goes on from that question.
      const here = stops.findIndex((el) => el === at || (at !== null && el.parentElement === at.parentElement && el.hasClass('kw-left-ask')));
      e.preventDefault();
      stops[Math.max(0, Math.min(stops.length - 1, here + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
      return;
    }
    // Letters are for the search, wherever the focus is.
    if (e.key.length === 1 && e.key !== ' ' && e.target !== this.search && !Platform.isMobile) this.search.focus();
  }
}
