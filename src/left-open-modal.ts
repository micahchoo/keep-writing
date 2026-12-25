// The list of the questions left open: three at a time, the newest first, and a search through all of them. It does
// not say how many there are. Somebody with four hundred knows that there are many, and came to write under one.
//
// A row that is on the screen stays where it is until the list closes, also when its question is answered meanwhile on
// another device: a finger may be on its way to the row below. It then says what became of it.

import { Modal, Platform, TFile, debounce } from 'obsidian';
import type { App, EventRef } from 'obsidian';
import { sayDay } from './day-words';
import { dayStamp } from './interview';
import { LeftOpen } from './left-open';
import type { Became, Folders, LeftAsk } from './left-open';
import { nameDialog } from './modals';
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

export interface LeftOpenActs {
  /** Go to where the answer is written. The list is closed by then. */
  answer(ask: LeftAsk): void;
  /** Why this question cannot be answered now, or null. Asked while the list still stands. */
  refuses(ask: LeftAsk): Promise<string | null>;
  letGo(ask: LeftAsk): Promise<void>;
  putBack(ask: LeftAsk): Promise<void>;
  draw(): void;
}

interface Row {
  ask: LeftAsk;
  is: Became;
  el: HTMLElement;
  question: HTMLElement;
  note: HTMLElement;
  act: HTMLButtonElement;
  /** An act of ours is being written. */
  isBusy: boolean;
  /** When the button got another meaning; on a phone also when the row came, because the dialog is still on its way up then. */
  changedAt: number;
}

/** What the second line says of a question that is not open any more. */
const BECAME: Record<Exclude<Became, 'open'>, string> = {
  written: 'Answered now',
  'let go': 'Let go',
  'answered elsewhere': 'Answered in another note',
  gone: 'Not in the note now',
};

/** Each row's second line has an id of its own in the window. */
let nth = 0;

const plainly = (text: string): string => text.normalize('NFKD').replace(/\p{Mn}/gu, '').toLowerCase();

/** Pure: whether a row holds every word that was typed: in the question, the note's name or the words it was asked about. */
export function holdsWords(ask: Pick<LeftAsk, 'question' | 'about'> & { file: { basename: string } }, query: string): boolean {
  const text = plainly(`${ask.question} ${ask.file.basename} ${ask.about}`);
  return plainly(query).split(/\s+/).filter(Boolean).every((w) => text.includes(w));
}

export class LeftOpenModal extends Modal {
  private readonly open_: LeftOpen;
  private readonly refs: [{ offref(ref: EventRef): void }, EventRef][] = [];
  private rows: Row[] = [];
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

  constructor(app: App, private readonly folders: Folders, private readonly acts: LeftOpenActs) {
    super(app);
    this.open_ = new LeftOpen(app, folders, () => { this.draw(); });
  }

  override onOpen(): void {
    this.openedAt = Date.now();
    this.modalEl.addClass('kw-left');
    this.setTitle('Questions you left open');
    nameDialog(this);
    const { contentEl } = this;
    // The key that opened this list, still held down, is not a press in it.
    this.modalEl.addEventListener('keydown', (e) => { this.isUsed ||= !e.repeat; this.onKey(e); }, true);
    this.modalEl.addEventListener('pointerdown', () => { this.isUsed = true; }, true);
    this.head = contentEl.createDiv({ cls: 'kw-note', text: 'Nothing is written under them yet. The newest come first.' });
    this.search = contentEl.createEl('input', { cls: 'kw-left-search', type: 'search', placeholder: 'Search all of them', attr: { 'aria-label': 'Search the questions you left open', enterkeyhint: 'search' } });
    const find = debounce(() => { this.find(this.search.value); }, SEARCH_MS, true);
    this.search.addEventListener('input', () => { find(); });
    this.list = contentEl.createEl('ul', { cls: 'kw-left-list', attr: { 'aria-label': 'Questions you left open' } });
    this.more = contentEl.createEl('button', { cls: 'kw-left-more' });
    this.more.addEventListener('click', (e) => { this.showMore(e); });
    this.more.hide();
    this.status = contentEl.createDiv({ cls: 'kw-left-status kw-note', attr: { role: 'status', tabindex: '-1' } });
    this.none = contentEl.createDiv({ cls: 'kw-left-none' });
    this.none.createEl('button', { text: 'Draw a question', cls: 'mod-cta' }).addEventListener('click', () => { this.close(); this.acts.draw(); }, { once: true });
    this.none.hide();
    // Until there is a row, the focus waits here, and not in the search, where Obsidian puts it: on a phone that brings
    // up the keyboard.
    this.search.tabIndex = -1;
    this.status.focus();
    this.watch();
    this.open_.want(this.shown + 1);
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
    this.open_.stop();
    for (const [from, ref] of this.refs) from.offref(ref);
    this.contentEl.empty();
  }

  private watch(): void {
    const { vault, metadataCache, workspace } = this.app;
    const changed = (file: unknown): void => { if (file instanceof TFile) this.open_.noteChanged(file); };
    this.refs.push(
      [vault, vault.on('modify', changed)],
      [vault, vault.on('create', (file) => { this.open_.notesMoved([file.path]); })],
      [vault, vault.on('delete', (file) => { this.open_.notesMoved([file.path]); })],
      [vault, vault.on('rename', (file, from) => { this.open_.notesMoved([file.path, from]); })],
      [metadataCache, metadataCache.on('changed', changed)],
      [workspace, workspace.on('editor-change', (_, info) => { changed(info.file); })],
    );
  }

  // -------------------------------------------------------------------------

  private matches(): LeftAsk[] {
    return this.open_.rows.filter((ask) => !this.query || holdsWords(ask, this.query));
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
    this.open_.want(words ? Infinity : this.shown + 1);
    this.draw();
  }

  private showMore(press: MouseEvent): void {
    // The button is where a row was a moment ago, or will be.
    if (press.detail > 1 || Date.now() - this.filledAt < SETTLE_MS) return;
    const from = this.rows.length;
    this.shown = from + (this.query ? FOUND_PAGE : PAGE);
    if (!this.query) this.open_.want(this.shown + 1);
    this.draw();
    // The button moved down: the focus goes on to the first of what came.
    this.rows[from]?.question.focus();
  }

  /** What is on the screen, brought up to what the notes say. Rows are put below others, never between them. */
  private draw(): void {
    if (this.isClosed) return;
    const { isSettled } = this.open_;
    const late = Date.now() - this.openedAt >= PATIENCE_MS;
    const now = this.matches();
    if (isSettled) for (const row of this.rows) this.follow(row);
    const has = new Set(this.rows.map((r) => r.ask.key));
    const others = now.filter((ask) => !has.has(ask.key));
    const room = this.shown - this.rows.length;
    if (isSettled || late || others.length >= room) {
      const come = others.splice(0, Math.max(0, room));
      for (const ask of come) this.rows.push(this.makeRow(ask));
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
    const text = isNone ? 'You left no question open.'
      : !isSettled ? (Date.now() - this.openedAt >= PATIENCE_MS && (this.query || this.rows.length < this.shown) ? 'Your daily notes are being read…' : '')
        : this.query && this.rows.length === 0 ? 'No open question has these words.'
          : this.open_.isAll && !this.more.isShown() ? (this.query ? 'That is every one with these words.' : 'That is all of them.') : '';
    if (this.status.getText() !== text && Date.now() - this.toldAt > TOLD_MS) this.status.setText(text);
  }

  private makeRow(ask: LeftAsk): Row {
    const el = this.list.createEl('li', { cls: 'kw-left-row' });
    const question = el.createEl('button', { cls: 'kw-left-ask' });
    question.createSpan({ cls: 'kw-left-question', text: ask.question, attr: { dir: 'auto' } });
    // Its name is the question and stays so; what became of it is read after that.
    const note = question.createSpan({ cls: 'kw-note', attr: { dir: 'auto', id: `kw-left-${++nth}` } });
    question.setAttrs({ 'aria-label': ask.question, 'aria-describedby': note.id });
    const act = el.createEl('button', { cls: 'kw-left-act' });
    const row: Row = { ask, is: 'open', el, question, note, act, isBusy: false, changedAt: Platform.isMobile ? Date.now() : 0 };
    question.addEventListener('click', (e) => { void this.answer(row, e); });
    act.addEventListener('click', (e) => { void this.letGo(row, e); });
    this.write(row);
    return row;
  }

  /** What a row says. Its height stays, so that nothing below it moves. */
  private write(row: Row): void {
    const { ask, is, question, note, act } = row;
    const isOpen = is === 'open';
    if (!isOpen) question.style.minHeight = `${question.offsetHeight}px`;
    note.setText(isOpen ? [this.nameOf(ask.file), ask.about && `on “${ask.about}”`, ask.again && 'you answered it before', ask.due && ask.due > dayStamp(new Date()) && `comes back on ${sayDay(ask.due)}`].filter(Boolean).join(' · ') : `${BECAME[is]} · ${this.nameOf(ask.file)}`);
    question.toggleClass('kw-left-over', !isOpen);
    question.setAttr('aria-disabled', String(!isOpen));
    const canAct = isOpen || is === 'let go';
    act.setText(is === 'let go' ? 'Put it back' : 'Let it go');
    act.setAttr('aria-label', `${act.getText()}: ${ask.question}`);
    // It goes out of sight, and the focus would go with it.
    if (!canAct && act.doc.activeElement === act) question.focus();
    act.setAttr('aria-disabled', String(!canAct));
  }

  /** The name of a day; with its folders when the name alone is no date, as in 2026/03/05. */
  private nameOf(file: TFile): string {
    return /\d{4}|\D{4}/.test(file.basename) ? file.basename : file.path.slice(this.folders.sittingsFolder.length + 1, -3);
  }

  private follow(row: Row): void {
    if (row.isBusy) return;
    const is = this.open_.became(row.ask);
    const ask = this.open_.rows.find((a) => a.key === row.ask.key) ?? row.ask;
    if (is === row.is && ask.file === row.ask.file && ask.about === row.ask.about && ask.sourceRef === row.ask.sourceRef && ask.due === row.ask.due) {
      // The name of a note is read off the note, and can have changed under it.
      if (is !== 'open' || row.note.getText().startsWith(this.nameOf(ask.file))) return;
    }
    if (is !== row.is) row.changedAt = Date.now();
    row.is = is;
    row.ask = ask;
    this.write(row);
  }

  // -------------------------------------------------------------------------

  private isPress(row: Row, press: MouseEvent): boolean {
    return !this.isClosed && !row.isBusy && press.detail <= 1 && Date.now() - row.changedAt >= SETTLE_MS;
  }

  private async answer(row: Row, press: MouseEvent): Promise<void> {
    if (!this.isPress(row, press) || row.is !== 'open') return;
    row.isBusy = true;
    const refused = await this.acts.refuses(row.ask).catch(refusalLine);
    row.isBusy = false;
    if (this.isClosed) return;
    if (refused) {
      this.tell(refused);
      this.open_.noteChanged(row.ask.file);
      return;
    }
    this.close();
    this.acts.answer(row.ask);
  }

  private async letGo(row: Row, press: MouseEvent): Promise<void> {
    if (!this.isPress(row, press) || (row.is !== 'open' && row.is !== 'let go')) return;
    const isBack = row.is === 'let go';
    row.isBusy = true;
    try {
      await (isBack ? this.acts.putBack(row.ask) : this.acts.letGo(row.ask));
      row.is = isBack ? 'open' : 'let go';
      row.changedAt = Date.now();
      if (!this.isClosed) {
        this.write(row);
        this.tell(isBack ? 'The question is open again.' : 'The question is let go. It stays in the note.');
      }
    } catch (e) {
      if (!this.isClosed) this.tell(refusalLine(e));
    } finally {
      row.isBusy = false;
      this.open_.noteChanged(row.ask.file);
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
