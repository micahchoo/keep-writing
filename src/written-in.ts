// Whether somebody has begun to write in a note since it was made. Told by their hand, not by the text: a template, or
// another plugin, fills a new note too.

import { MarkdownView } from 'obsidian';
import type { App, TFile } from 'obsidian';
import { hasLoaded, openView, openViews } from './note-write';
import { windowsOf } from './one-press';

const SIGNS = ['beforeinput', 'compositionstart', 'paste', 'drop'] as const;
const EDITS = ['Enter', 'Backspace', 'Delete', 'Tab'];
/** Obsidian opens a note that it has just made some milliseconds later. One that is made in the background opens in no pane. */
const PANE_MS = 300;
/** A note on a slow disk is in its pane long after its name is. */
const LOADED_MS = 25_000;
const LOOK_MS = 15;
/** For so long another program can still be filling the note, and how often that is looked at. */
const FILLED_MS = 3000;
const PASS_MS = 250;

export class WrittenIn {
  is = false;
  private until = 0;
  private readonly windows: Set<Window>;

  constructor(private readonly app: App, private readonly file: TFile) {
    this.windows = windowsOf(app);
    for (const win of this.windows) {
      win.addEventListener('keydown', this.onKey, true);
      for (const type of SIGNS) win.addEventListener(type, this.onSign, true);
    }
  }

  stop(): void {
    for (const win of this.windows) {
      win.removeEventListener('keydown', this.onKey, true);
      for (const type of SIGNS) win.removeEventListener(type, this.onSign, true);
    }
  }

  /** Wait until the note stands in its pane, when it gets one. */
  async opened(): Promise<void> {
    const rest = (): Promise<void> => new Promise((resolve) => { window.setTimeout(resolve, LOOK_MS); });
    const since = Date.now();
    while (!openView(this.app, this.file)) {
      if (Date.now() - since > PANE_MS) return;
      await rest();
    }
    for (let view = openView(this.app, this.file); view && Date.now() - since < LOADED_MS; view = openView(this.app, this.file)) {
      if (await hasLoaded(this.app, view)) return;
      await rest();
    }
  }

  /** Wait a moment. False when the making of the note is over. */
  async passes(): Promise<boolean> {
    this.until ||= Date.now() + FILLED_MS;
    await new Promise((resolve) => { window.setTimeout(resolve, PASS_MS); });
    return Date.now() < this.until;
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if ((e.key.length === 1 && !e.ctrlKey && !e.metaKey) || EDITS.includes(e.key)) this.onSign(e);
  };

  private readonly onSign = (e: Event): void => {
    const { target } = e;
    if (openViews(this.app, this.file).some((v: MarkdownView) => (target as Node | null)?.instanceOf(Node) && v.contentEl.contains(target as Node))) this.is = true;
  };
}
