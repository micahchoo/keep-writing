// An old text on a page of its own. It says what was left out and why, and one press leads to writing about it. There is no
// number, nothing to mark as done, and closing it writes nothing.
//
// The page has one height, whatever is on it, so that the buttons stay where they are from one text to the next.

import { Modal, Platform } from 'obsidian';
import type { App } from 'obsidian';
import { nameDialog } from './modals';
import type { OldText } from './read-again';
import { refusalLine } from './refusal';

export interface ReadAgainActs {
  /** Another text by chance; null when there is none but `now`. */
  next(now: OldText | null): Promise<OldText | null>;
  /** Why nobody can write about this text now, or null. Asked while the page still stands. */
  refuses(text: OldText): Promise<string | null>;
  /** Write about it, under the question that was typed, or a fixed one. The page is closed by then. */
  write(text: OldText, asked: string): void;
  /** Let the model make questions about it. Null when the model is off. */
  model: ((text: OldText) => void) | null;
  open(text: OldText): void;
  /** Answer the question again that this text is an answer to. The page is closed by then. */
  again(text: OldText): void;
  draw(): void;
}

/** The page as it was left, when what was to be written could not be. */
export interface LeftAt {
  text: OldText;
  asked: string;
}

/** On a phone the second tap of two lands on what has just opened, and it is a tap like the first. */
const EARLY_MS = 600;

let nth = 0;

export class ReadAgainModal extends Modal {
  private text: OldText | null = null;
  /** The texts before this one: without a name nobody could find one again. */
  private readonly before: OldText[] = [];
  private page!: HTMLElement;
  private asked!: HTMLInputElement;
  private from!: HTMLElement;
  private status!: HTMLElement;
  private form!: HTMLElement;
  private none!: HTMLElement;
  private back!: HTMLButtonElement;
  private where!: HTMLButtonElement;
  private readonly openedAt = Date.now();
  private isBusy = false;
  private isClosed = false;

  constructor(app: App, private readonly acts: ReadAgainActs, private readonly leftAt: LeftAt | null = null) {
    super(app);
  }

  get isShowing(): boolean {
    return !this.isClosed;
  }

  override onOpen(): void {
    this.modalEl.addClass('kw-read');
    this.setTitle('An old text of yours');
    nameDialog(this);
    const { contentEl } = this;
    // The key that opened this page, still held down, is not a press on it.
    this.modalEl.addEventListener('keydown', (e) => { if (e.repeat && (e.key === 'Enter' || (e.key === ' ' && e.target !== this.asked))) e.preventDefault(); }, true);
    this.form = contentEl.createDiv();
    this.form.createDiv({ cls: 'kw-note', text: 'Its name and its date are left out. Read it as if somebody else had written it.' });
    this.page = this.form.createDiv({ cls: 'kw-read-page', attr: { tabindex: '0', role: 'article', 'aria-label': 'The text' } });
    const id = `kw-read-${++nth}`;
    this.form.createEl('label', { text: 'What would you ask the person who wrote this?', attr: { for: id } });
    this.asked = this.form.createEl('input', { type: 'text', cls: 'kw-read-ask', placeholder: 'You can leave this empty', attr: { id, enterkeyhint: 'go' } });
    const actions = this.form.createDiv({ cls: 'kw-place-actions' });
    const write = this.button(actions, 'Write about it', () => { void this.leave((text) => { this.acts.write(text, this.asked.value); }); });
    write.addClass('mod-cta');
    this.asked.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      if (!e.repeat) write.click();
    });
    const { model } = this.acts;
    if (model) this.button(actions, 'Let the model ask', () => { void this.leave((text) => { model(text); }); });
    this.button(actions, 'Another text', () => { void this.another(); });
    this.where = this.button(actions, 'Where is it from?', () => { this.say(); });
    // What comes and goes stands last, so that nothing else moves.
    this.back = this.button(actions, 'The one before', () => { this.goBack(); });
    this.back.hide();
    this.from = this.form.createDiv({ cls: 'kw-read-from kw-note', attr: { role: 'status' } });
    if (model) this.form.createDiv({ cls: 'kw-note kw-read-sends', text: '“Let the model ask” sends the words above to the server in your settings, without name and date. Nothing is sent before.' });
    this.none = contentEl.createDiv();
    this.none.createEl('p', { text: 'There is no old text to read yet. This looks in your writing folders for a paragraph or more that is three weeks old.' });
    this.button(this.none.createDiv({ cls: 'kw-place-actions' }), 'Draw a question', () => { this.close(); this.acts.draw(); });
    this.none.hide();
    this.status = contentEl.createDiv({ cls: 'kw-left-status kw-note', attr: { role: 'status' } });
    this.page.focus();
    if (this.leftAt) {
      this.show(this.leftAt.text);
      this.asked.value = this.leftAt.asked;
    } else void this.another();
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

  /** A button. The second click of a double click is no press. */
  private button(to: HTMLElement, text: string, press: () => void): HTMLButtonElement {
    const el = to.createEl('button', { text, attr: { type: 'button' } });
    el.addEventListener('click', (e) => { if (e.detail < 2 && !this.isBusy && !this.isClosed && !this.isEarly()) press(); });
    return el;
  }

  private isEarly(): boolean {
    return Platform.isMobile && Date.now() - this.openedAt < EARLY_MS;
  }

  /** Say it where it is seen: on a phone the end of the page can be below the edge. */
  private tell(message: string): void {
    this.status.setText(message);
    this.status.scrollIntoView({ block: 'nearest' });
  }

  private show(text: OldText): void {
    this.text = text;
    this.page.empty();
    for (const block of text.page) this.page.createEl('p', { text: block, attr: { dir: 'auto' } });
    this.page.scrollTop = 0;
    this.from.empty();
    this.where.setAttr('aria-expanded', 'false');
    this.back.toggle(this.before.length > 0);
    this.status.setText('');
  }

  private async another(): Promise<void> {
    this.isBusy = true;
    try {
      const next = await this.acts.next(this.text);
      if (this.isClosed) return;
      if (next) {
        if (this.text) this.before.push(this.text);
        this.show(next);
      } else if (this.text) this.tell('There is no other old text.');
      else {
        this.form.hide();
        this.none.show();
        this.none.querySelector('button')?.focus();
      }
    } catch (e) {
      this.tell(refusalLine(e));
    } finally {
      this.isBusy = false;
    }
  }

  private goBack(): void {
    const text = this.before.pop();
    if (!text) return;
    this.show(text);
    // The button can have gone, and the focus with it.
    if (!this.back.isShown()) this.page.focus();
  }

  /** What was left out, for whoever wants to know after all; a second press takes it away. */
  private say(): void {
    const { text } = this;
    const isShown = this.where.getAttribute('aria-expanded') === 'true';
    this.where.setAttr('aria-expanded', String(!isShown));
    if (isShown) this.from.empty();
    if (isShown || !text) return;
    const { title } = text.paragraph;
    const day = text.day === null ? 'no day is known' : title.includes(text.day) ? '' : text.day;
    this.from.createDiv({ text: [`From ${title}`, day, text.question && `under “${text.question}”`].filter(Boolean).join(' · '), attr: { dir: 'auto' } });
    this.button(this.from, 'Open the note', () => {
      this.close();
      this.acts.open(text);
    });
    if (text.question) this.button(this.from, 'Answer that question again', () => { void this.leave((now) => { this.acts.again(now); }); });
    this.from.scrollIntoView({ block: 'nearest' });
  }

  /** Close the page for something that needs its text, when the text still stands. */
  private async leave(act: (text: OldText) => void): Promise<void> {
    const { text } = this;
    if (!text) return;
    this.isBusy = true;
    const refused = await this.acts.refuses(text).catch(refusalLine);
    this.isBusy = false;
    if (this.isClosed) return;
    if (refused) {
      this.tell(refused);
      return;
    }
    this.close();
    act(text);
  }
}
