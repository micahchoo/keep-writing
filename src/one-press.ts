// One press does one thing. A press that closes a list and puts the cursor in a note is still going on when the note
// has the focus: a held Enter typed empty lines there, and the second click of a double click moved the cursor.

import type { App } from 'obsidian';

/** Longer than any system lets pass between the two clicks of a double click. */
const SECOND_CLICK_MS = 700;
const CLICKS = ['mousedown', 'mouseup', 'click', 'dblclick'] as const;
const KEYS = ['keydown', 'keyup'] as const;

/** Every window with a note in it, and the one in front. */
export function windowsOf(app: App): Set<Window> {
  const windows = new Set<Window>([activeWindow]);
  app.workspace.iterateAllLeaves((leaf) => { windows.add(leaf.view.containerEl.win); });
  return windows;
}

/**
 * Until the key of this press is let go of, and until the time for a second click is over, it does nothing more in any window.
 * `enter` holds back a second Enter in that time too: a press in a hurry, like the second click.
 * Obsidian sees a click before we do, and makes the pane under it the active one: `secondClick` is there to set that right.
 */
export function endPress(app: App, secondClick: () => void = () => {}, { enter = false } = {}): void {
  const windows = windowsOf(app);
  const stop = (e: Event): void => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const since = Date.now();
  const onKey = (e: KeyboardEvent): void => {
    const isHasty = enter && e.key === 'Enter' && Date.now() - since < SECOND_CLICK_MS;
    if (isHasty || (e.type === 'keydown' && e.repeat)) stop(e);
    else for (const win of windows) for (const type of KEYS) win.removeEventListener(type, onKey, true);
  };
  const onClick = (e: MouseEvent): void => {
    if (e.detail < 2) return;
    stop(e);
    secondClick();
  };
  for (const win of windows) {
    for (const type of KEYS) win.addEventListener(type, onKey, true);
    for (const type of CLICKS) win.addEventListener(type, onClick, true);
  }
  window.setTimeout(() => {
    for (const win of windows) for (const type of CLICKS) win.removeEventListener(type, onClick, true);
  }, SECOND_CLICK_MS);
}
