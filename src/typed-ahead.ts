// What somebody types between a press that leads into a note and the moment its cursor stands there.
//
// The note opens first, with its cursor at the top; then the question is written, and the cursor goes under it. Letters
// typed in that moment landed at the top of the note, in front of the properties or in them (7 of 12, 2026-12-24). They
// are held here and typed where the cursor comes to be.

import type { App, Editor } from 'obsidian';
import { windowsOf } from './one-press';

/** Longer than any note takes to open. What was held is given back by then, wherever the cursor is. */
const MOST_MS = 4000;

export class TypedAhead {
  private text = '';
  private under = 0;
  private stop: (() => void) | null = null;

  constructor(private readonly app: App) {}

  /** From here on, letters wait. Called at the press itself. */
  begin(): void {
    this.under++;
    if (this.stop) return;
    this.text = '';
    const windows = windowsOf(this.app);
    // The dialog of the press is on its way out, and still has the focus. One that opens from now on is there to be typed in.
    const leaving = new Set([...windows].flatMap((win) => Array.from(win.document.querySelectorAll('.modal-container'))));
    const isFor = (e: Event): boolean => {
      const dialog = (e.target as Node | null)?.instanceOf(Element) ? (e.target as Element).closest('.modal-container') : null;
      return !dialog || leaving.has(dialog);
    };
    const take = (e: Event, text: string | null): void => {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.text = text === null ? this.text.replace(/[\s\S]$/u, '') : this.text + text;
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.isComposing || !isFor(e)) return;
      const isLetter = e.key.length === 1 && ((!e.ctrlKey && !e.metaKey && !e.altKey) || e.getModifierState('AltGraph'));
      if (!isLetter && !['Enter', 'Backspace', 'Tab'].includes(e.key)) return;
      if (isLetter) take(e, e.key);
      else take(e, e.key === 'Backspace' ? null : e.key === 'Enter' ? '\n' : '');
    };
    // Letters that come without a key: from another program, or from a list of signs.
    const onInput = (e: InputEvent): void => {
      if (!e.isComposing && e.inputType === 'insertText' && e.data && isFor(e)) take(e, e.data);
    };
    for (const win of windows) {
      win.addEventListener('keydown', onKey, true);
      win.addEventListener('beforeinput', onInput, true);
    }
    const timer = window.setTimeout(() => { this.giveUp(); }, MOST_MS);
    this.stop = () => {
      this.stop = null;
      window.clearTimeout(timer);
      for (const win of windows) {
        win.removeEventListener('keydown', onKey, true);
        win.removeEventListener('beforeinput', onInput, true);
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

  /** What the press began is over. When its cursor was never placed, the letters go where the next ones would go. */
  end(): void {
    this.under--;
    if (this.under <= 0) this.giveUp();
  }

  private giveUp(): void {
    this.under = 0;
    const view = this.app.workspace.activeEditor;
    const { editor } = view ?? {};
    if (editor?.hasFocus()) this.give(editor, activeDocument.body);
    else this.stop?.();
  }
}
