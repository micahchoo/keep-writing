// What somebody types between a press that leads into a note and the moment its cursor stands there.
//
// The note opens first, with its cursor at the top; then the question is written, and the cursor goes under it. Letters
// typed in that moment landed at the top of the note, in front of the properties or in them (7 of 12, 2026-12-24). They
// are held here and typed where the cursor comes to be. So is what is pasted. Signs that are composed from several keys
// cannot be: the system puts them together in the field that has the focus.

import { MarkdownView } from 'obsidian';
import type { App, Editor, TFile } from 'obsidian';
import { hasLoaded } from './note-write';
import { windowsOf } from './one-press';

/** Longer than any press takes (main.ts, OPEN_MS). Keys must not be held for ever. */
const MOST_MS = 30_000;

export class TypedAhead {
  private text = '';
  private under = 0;
  private stop: (() => void) | null = null;

  /** The note that was in front at the press, and the one that the press led to. */
  private notes: (TFile | null)[] = [];

  /** `lost` gets words that have no place: the pane was closed, or another note is in front. */
  constructor(private readonly app: App, private readonly lost: (words: string) => void) {}

  /** From here on, letters wait. Called at the press itself. */
  begin(): void {
    this.under++;
    if (this.stop) return;
    this.text = '';
    this.notes = [this.app.workspace.getActiveFile()];
    const windows = windowsOf(this.app);
    // The dialog of the press is on its way out, and still has the focus. One that opens from now on is there to be typed in.
    const leaving = new Set([...windows].flatMap((win) => Array.from(win.document.querySelectorAll('.modal-container'))));
    const isFor = (e: Event): boolean => {
      const dialog = (e.target as Node | null)?.instanceOf(Element) ? (e.target as Element).closest('.modal-container') : null;
      return !dialog || leaving.has(dialog);
    };
    const take = (e: Event, text: string | RegExp): void => {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.text = typeof text === 'string' ? this.text + text : this.text.replace(text, '');
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.isComposing || !isFor(e)) return;
      const isLetter = e.key.length === 1 && ((!e.ctrlKey && !e.metaKey && !e.altKey) || e.getModifierState('AltGraph'));
      if (isLetter) take(e, e.key);
      else if (e.key === 'Enter') take(e, '\n');
      else if (e.key === 'Backspace') take(e, e.ctrlKey || e.altKey || e.metaKey ? /\S*\s*$/ : /[\s\S]$/u);
      // Nothing stands behind what is held, so Delete does nothing. In the note it cut today's first letter.
      else if (e.key === 'Tab' || e.key === 'Delete') take(e, '');
    };
    // Letters that come without a key: from another program, or from a list of signs.
    const onInput = (e: InputEvent): void => {
      if (!e.isComposing && e.inputType === 'insertText' && e.data && isFor(e)) take(e, e.data);
    };
    const onPaste = (e: ClipboardEvent): void => {
      const text = e.clipboardData?.getData('text/plain');
      if (text && isFor(e)) take(e, text.replace(/\r\n?/g, '\n'));
    };
    for (const win of windows) {
      win.addEventListener('keydown', onKey, true);
      win.addEventListener('beforeinput', onInput, true);
      win.addEventListener('paste', onPaste, true);
    }
    const timer = window.setTimeout(() => { this.giveUp(); }, MOST_MS);
    this.stop = () => {
      this.stop = null;
      window.clearTimeout(timer);
      for (const win of windows) {
        win.removeEventListener('keydown', onKey, true);
        win.removeEventListener('beforeinput', onInput, true);
        win.removeEventListener('paste', onPaste, true);
      }
    };
  }

  /** The cursor is where it has to be: type what waited. */
  give(editor: Editor, box: HTMLElement): void {
    if (!this.stop) return;
    this.stop();
    const { text } = this;
    this.text = '';
    // With vim keys and outside its insert mode, letters are commands and no words.
    if (text && !box.querySelector('.cm-vimMode')) editor.replaceSelection(text);
  }

  /** The press led to this note, and it is open. */
  reached(file: TFile): void {
    this.notes.push(file);
  }

  /** What the press began is over. */
  end(): void {
    this.under--;
    if (this.under <= 0) this.giveUp();
  }

  /**
   * The cursor was never placed. The words go where the next ones would go when that is the note in front at the press,
   * or the one it led to. A note that is still being read would lose them, and another one has nothing to do with them.
   */
  private giveUp(): void {
    this.under = 0;
    if (!this.stop) return;
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    const file = view?.file;
    if (file && view.editor.hasFocus() && this.notes.includes(file)) {
      void hasLoaded(this.app, view).then((is) => {
        if (is && view.file === file) this.give(view.editor, activeDocument.body);
        else this.drop();
      });
    } else this.drop();
  }

  private drop(): void {
    this.stop?.();
    const words = this.text.trim();
    this.text = '';
    if (words) this.lost(words);
  }
}
