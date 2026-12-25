// How a place is offered and left: a notice the next sitting opens with, the
// same offer as a dialog for whoever asks for it, and the form that takes the
// owner's own words. What a place is, and every write, is place.ts's.
//
// The notice is not a dialog because someone who opens today's note to write
// must not have to answer first. It goes when they type, and counts as made
// only when it stood long enough to be read.

import { Modal, Notice, Platform, Setting, TextAreaComponent } from 'obsidian';
import type { App, TFile } from 'obsidian';
import { dailyNotesOf, isNamedNow, namedDayIn } from './daily';
import { dayStamp } from './interview';
import type { Found } from './place';
import { isSitting } from './target';

/** Which place this device last offered unasked, and on which days. */
interface Offered {
  left: string;
  days: string[];
}
const OFFERED = 'keep-writing-place-offered';
/** Put off this often, a place waits in the draw and in the palette, and is not brought up again. */
const MOST_DAYS = 3;

/** Less than this on the screen is an offer nobody has read. */
const READ_MS = 4000;

/** Someone who typed in a note less than this ago is writing there, not coming back. */
const WRITING_MS = 30 * 60_000;

/** When this device last typed in each note, since Obsidian started. */
export class Typing {
  private last = new Map<string, number>();
  private seen = Date.now();

  in(path: string, now: number = Date.now()): void {
    this.last.set(path, now);
    this.seen = now;
  }

  /** Its title is a place to type too. */
  renamed(from: string, to: string): void {
    const typed = this.last.get(from);
    if (typed === undefined) return;
    this.last.delete(from);
    this.last.set(to, typed);
  }

  /** Whether this move of the hand is the first sign of the owner in as long. */
  back(now: number = Date.now()): boolean {
    const away = now - this.seen >= WRITING_MS;
    this.seen = now;
    return away;
  }

  /** Whether the owner is still at work in any of these notes. */
  goesOn(paths: string[], now: number = Date.now()): boolean {
    return paths.some((path) => now - (this.last.get(path) ?? -Infinity) < WRITING_MS);
  }
}

export interface OfferActions {
  go: () => void;
  drop: () => void;
}

/** Pure: when a place was left, as a person says it. Empty when its day is not known: an old bookmark, or a clock that was fast. */
export function whenLeft(left: string, now: Date): string {
  const then = new Date(left);
  const day = dayStamp(then);
  if (day === dayStamp(now)) return 'today';
  if (then.getFullYear() < 2000 || then > now) return '';
  if (day === dayStamp(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return 'yesterday';
  return then.toLocaleDateString(undefined, { day: 'numeric', month: 'long', ...(then.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
}

/** Pure: whether this is the note of today's sitting. A daily note can be named in any format, so a note made today counts too, where no name says a day. */
export function isTodaysNote(app: App, file: TFile | null, sittingsFolder: string, now: Date): boolean {
  if (!file || file.extension !== 'md') return false;
  const { path } = file;
  const today = dayStamp(now);
  const named = file.basename.includes(today);
  // Named for no day at all; a note named for another day is that day's.
  const madeToday = !/\d{4}-\d{2}-\d{2}/.test(file.basename) && dayStamp(new Date(file.stat.ctime)) === today;
  if (isSitting(file, sittingsFolder)) {
    const dayOf = namedDayIn(app, sittingsFolder);
    const day = dayOf(file);
    if (named || day === today || isNamedNow(app, file, sittingsFolder, now.getTime())) return true;
    // Where the others have their day in the name, one without is an old day that was renamed, or no day at all. The time of
    // its file says nothing then: on a new device every note is of today.
    return day === null && madeToday && !app.vault.getMarkdownFiles().some((f) => isSitting(f, sittingsFolder) && dayOf(f) !== null);
  }
  // Obsidian's own daily note, in a vault where nothing of ours was ever set up.
  // At the top of the vault any new note would pass for one, so there only the name counts.
  const daily = dailyNotesOf(app);
  if (!daily) return false;
  return daily.folder ? path.startsWith(`${daily.folder}/`) && (named || madeToday) : !path.includes('/') && named;
}

function renderOffer(el: HTMLElement, { place, says, file, there }: Found, actions: OfferActions, close: () => void): void {
  el.addClass('kw-place');
  el.createDiv({ text: says || 'The end of the note', cls: 'kw-place-says' });
  if (place.words && place.excerpt) el.createDiv({ text: `At “${place.excerpt}”`, cls: 'kw-note' });
  el.createDiv({ text: [file.basename, whenLeft(place.left, new Date())].filter(Boolean).join(' · '), cls: 'kw-note' });
  if (!there) el.createDiv({ text: 'The paragraph itself was not found in the note.', cls: 'kw-note' });
  const row = el.createDiv({ cls: 'kw-place-actions' });
  const button = (text: string, run: () => void, cls?: string): void => {
    row.createEl('button', { text, ...(cls ? { cls } : {}) }).addEventListener('click', () => { close(); run(); }, { once: true });
  };
  button(there ? 'Go there' : 'Open the note', actions.go, 'mod-cta');
  button('Later', () => {});
  button('Drop it', actions.drop);
}

/** The offer, asked for. Escape is "later". */
export class PlaceModal extends Modal {
  constructor(app: App, private found: Found, private actions: OfferActions) {
    super(app);
  }

  override onOpen(): void {
    this.setTitle('You left a place to return to');
    renderOffer(this.contentEl.createDiv(), this.found, this.actions, () => this.close());
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}

/**
 * The offer a sitting opens with. One at a time; at most once a day for one
 * place, on three days. What it has offered is kept on this device alone:
 * the place itself says whether it was taken.
 */
export class PlaceNotice {
  private shown: { notice: Notice; left: string; timer: number } | null = null;

  constructor(private app: App) {}

  /** Whether this place may be brought up now. */
  allows(left: string, now: Date): boolean {
    if (this.shown?.left === left) return false;
    const before = this.offered();
    return before?.left !== left || (!before.days.includes(dayStamp(now)) && before.days.length < MOST_DAYS);
  }

  show(found: Found, actions: OfferActions): void {
    this.hide();
    const { left } = found.place;
    const body = createFragment();
    const el = body.createDiv();
    el.createDiv({ text: 'You left a place to return to', cls: 'kw-place-title' });
    const notice = new Notice(body, 0);
    // Answered, it was read.
    renderOffer(el, found, actions, () => { this.count(left); this.hide(); });
    this.shown = { notice, left, timer: this.countWhenRead(left) };
  }

  /** Taken away before it was read, it is offered again at the next return. */
  hide(): void {
    if (!this.shown) return;
    window.clearTimeout(this.shown.timer);
    this.shown.notice.hide();
    this.shown = null;
  }

  private countWhenRead(left: string): number {
    return window.setTimeout(() => {
      if (!this.shown) return;
      if (activeDocument.hidden) this.shown.timer = this.countWhenRead(left);
      else this.count(left);
    }, READ_MS);
  }

  /** Today is one of the days this place was offered on. */
  private count(left: string): void {
    const before = this.offered();
    const days = before?.left === left ? before.days : [];
    const today = dayStamp(new Date());
    if (!days.includes(today)) this.app.saveLocalStorage(OFFERED, { left, days: [...days, today] });
  }

  private offered(): Offered | null {
    const held = this.app.loadLocalStorage(OFFERED) as Partial<Offered> | null;
    return typeof held?.left === 'string' && Array.isArray(held.days) ? { left: held.left, days: held.days } : null;
  }
}

/**
 * The owner's own words for a place. It closes only when they are saved: until
 * then they are nowhere else. Closed by hand, `kept` gets what was typed, for
 * the next time it opens.
 */
export class LeaveModal extends Modal {
  private words: string;
  private saving = false;

  constructor(
    app: App,
    private at: string,
    draft: string,
    private leave: (words: string) => Promise<{ left: boolean; said: string }>,
    private kept: (draft: string) => void,
  ) {
    super(app);
    this.words = draft;
  }

  override onOpen(): void {
    this.setTitle('Leave a place to return to');
    const { contentEl } = this;
    contentEl.addClass('kw-leave');
    if (this.at) contentEl.createDiv({ text: `At “${this.at}”`, cls: 'kw-note' });
    const area = new TextAreaComponent(contentEl).setPlaceholder('What do you want to come back to?').setValue(this.words).onChange((words) => { this.words = words; });
    area.inputEl.rows = 3;
    area.inputEl.setAttr('aria-label', 'What do you want to come back to?');
    const refused = contentEl.createDiv({ cls: 'kw-leave-refused', attr: { role: 'alert' } });
    const save = async (): Promise<void> => {
      if (this.saving) return;
      this.saving = true;
      const { left, said } = await this.leave(this.words);
      this.saving = false;
      if (!left) { refused.setText(said); return; }
      this.words = '';
      this.close();
    };
    area.inputEl.addEventListener('keydown', (e) => {
      // Enter ends an input-method word too, and on a phone it is the only way to a new line.
      if (e.key !== 'Enter' || e.isComposing || e.shiftKey || Platform.isMobile) return;
      e.preventDefault();
      void save();
    });
    new Setting(contentEl).addButton((b) => b.setButtonText('Leave it here').setCta().onClick(() => void save()));
    area.inputEl.focus();
    // Words from last time are a proposal: typing replaces them.
    area.inputEl.select();
  }

  override onClose(): void {
    this.kept(this.words);
    this.contentEl.empty();
  }
}
