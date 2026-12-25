// One press does one thing. A press that closes a list and puts the cursor in a note is still going on when the note
// has the focus: a held Enter typed empty lines there, and the second click of a double click moved the cursor.

import type { App } from 'obsidian';

/** Longer than any system lets pass between the two clicks of a double click. */
const SECOND_CLICK_MS = 700;

/**
 * Until the key of this press is let go of, or the time for a second click is over, it does nothing more in any window.
 * Obsidian sees a click before we do, and makes the pane under it the active one: `secondClick` is there to set that right.
 */
export function endPress(app: App, press: MouseEvent, secondClick: () => void): void {
  const windows = new Set<Window>([activeWindow]);
  app.workspace.iterateAllLeaves((leaf) => { windows.add(leaf.view.containerEl.win); });
  const isKey = press.detail === 0;
  const stop = (e: Event): void => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const onKey = (e: KeyboardEvent): void => { if (e.repeat) stop(e); else end(); };
  const onClick = (e: MouseEvent): void => {
    if (e.detail < 2) return;
    stop(e);
    secondClick();
  };
  const clicks = ['mousedown', 'mouseup', 'click', 'dblclick'] as const;
  const end = (): void => {
    for (const win of windows) {
      win.removeEventListener('keydown', onKey, true);
      win.removeEventListener('keyup', end, true);
      for (const type of clicks) win.removeEventListener(type, onClick, true);
    }
  };
  for (const win of windows) {
    if (isKey) {
      win.addEventListener('keydown', onKey, true);
      win.addEventListener('keyup', end, true);
    } else {
      for (const type of clicks) win.addEventListener(type, onClick, true);
    }
  }
  if (!isKey) window.setTimeout(end, SECOND_CLICK_MS);
}
