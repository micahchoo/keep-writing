// Writing into a note the owner may be typing in.
//
// A note that is open is changed in its editor, only where it changes, and then
// saved: what is typed in the meantime stays whole. Through the file it was
// merged in by guesswork, once in the middle of a word (6 of 6, 2026-12-22).
// Where the cursor goes, in this editor and in any other that shows the note,
// is carried-cursor.ts's.

import { MarkdownView, getFrontMatterInfo } from 'obsidian';
import type { App, TFile } from 'obsidian';
import { Refused } from './refusal';

/** One stretch of a text and what goes in its place. */
export interface Hunk {
  from: number;
  to: number;
  text: string;
}

function hunk(before: string, after: string, at: number): Hunk[] {
  if (before === after) return [];
  const most = Math.min(before.length, after.length);
  let head = 0;
  while (head < most && before[head] === after[head]) head++;
  let tail = 0;
  while (tail < most - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  return [{ from: at + head, to: at + before.length - tail, text: after.slice(head, after.length - tail) }];
}

/** Pure: what changed, in the properties and in the body apart, because the plugin writes one place in each. */
export function hunksOf(before: string, after: string): Hunk[] {
  const [a, b] = [getFrontMatterInfo(before).contentStart, getFrontMatterInfo(after).contentStart];
  return [...hunk(before.slice(0, a), after.slice(0, b), 0), ...hunk(before.slice(a), after.slice(b), a)];
}

/** The end of the line that `at` is in, before its line ending. */
function lineEnd(text: string, at: number): number {
  const next = text.indexOf('\n', at);
  const end = next < 0 ? text.length : next;
  return end > at && text[end - 1] === '\r' ? end - 1 : end;
}

/**
 * Pure: the end of a line of `before`, in a text that has been typed in since.
 * Words typed on at that end are part of the line. Null when that end itself
 * was changed.
 */
export function carriedEnd(before: string, end: number, now: string): number | null {
  const [change] = hunk(before, now, 0);
  if (!change || end < change.from) return end;
  if (end > change.to || (end === change.to && change.from < end)) return end + now.length - before.length;
  return change.from === change.to ? lineEnd(now, end) : null;
}

/** Long enough for a program that had read the note before our write to have written it back. */
const CONFIRM_MS = 150;

/**
 * Whether the note on disk holds what was written, now and a moment later. A
 * sync that read the note just before our write puts the old text back just
 * after it, and one look said "kept" of an answer that was gone again. In a
 * note with Windows line endings, Obsidian's merge of words typed meanwhile
 * can do the same.
 */
export async function staysWritten(app: App, file: TFile, holds: (text: string) => boolean): Promise<boolean> {
  const isThere = (text: string): boolean => {
    try {
      return holds(text);
    } catch {
      return false; // Read in the middle of another program's write.
    }
  };
  if (!isThere(await app.vault.read(file))) return false;
  await new Promise((resolve) => { window.setTimeout(resolve, CONFIRM_MS); });
  // An open editor is what the next save writes, so it must hold it too.
  const view = openView(app, file);
  return isThere(await app.vault.read(file)) && (view?.getMode() !== 'source' || isThere(view.getViewData()));
}

/** The editor that shows this note, the active pane first: two panes can each hold words the other has not seen. */
export function openView(app: App, file: TFile): MarkdownView | null {
  const { workspace } = app;
  const views = [workspace.getActiveViewOfType(MarkdownView), ...workspace.getLeavesOfType('markdown').map((leaf) => leaf.view)];
  return views.find((v): v is MarkdownView => v instanceof MarkdownView && v.file?.path === file.path) ?? null;
}

/** Obsidian needs a moment to see what another program wrote; more than this is not that. */
const SEEN_TRIES = 20;
const SEEN_MS = 25;

/** Whether the file on disk is the one Obsidian last read or wrote. When it is not, saving the editor would write over another program's lines. */
async function isAsKnown(app: App, file: TFile): Promise<boolean> {
  const stat = await app.vault.adapter.stat(file.path);
  return stat?.mtime === file.stat.mtime && stat.size === file.stat.size;
}

/** Wait until Obsidian has seen what was written from outside, and has merged it into the editor. */
async function outsideSeen(app: App, file: TFile): Promise<boolean> {
  for (let i = 0; i < SEEN_TRIES; i++) {
    if (await isAsKnown(app, file)) return true;
    await new Promise((resolve) => { window.setTimeout(resolve, SEEN_MS); });
  }
  return false;
}

/** Pure: a disk that is full, a file that is read-only or gone. The owner reads why, whatever was being written. */
export const notSaved = (file: TFile, e: unknown): Refused =>
  e instanceof Refused ? e : new Refused(`${file.basename} could not be saved: ${e instanceof Error ? e.message : String(e)}`);

/** Save what is in the editor. */
export async function saveView(view: MarkdownView, file: TFile): Promise<void> {
  try {
    await view.save();
  } catch (e) {
    throw notSaved(file, e);
  }
}

/** Change the file itself. */
async function processNote(app: App, file: TFile, change: (text: string) => string): Promise<void> {
  let ours = false;
  try {
    await app.vault.process(file, (text) => {
      ours = true;
      const changed = change(text);
      ours = false;
      return changed;
    });
  } catch (e) {
    throw ours ? e : notSaved(file, e);
  }
}

const asShown = (text: string): string => text.replace(/\r\n/g, '\n');

/**
 * Change a note and save it. `change` gets the text as it is at that moment and
 * may refuse by throwing; then nothing is written. False when the note was
 * being written from outside in the same moment: nothing is written, and the
 * caller may try again.
 */
export async function writeNote(app: App, file: TFile, change: (text: string) => string): Promise<boolean> {
  const view = openView(app, file);
  if (view?.getMode() !== 'source') {
    await processNote(app, file, change);
    return true;
  }
  if (!(await outsideSeen(app, file))) return false;
  let shown = view.getViewData();
  let disk = await app.vault.read(file);
  if (disk !== shown && asShown(disk) !== shown) {
    // The editor is ahead by what was typed since the last save.
    if (!(await isAsKnown(app, file))) return false;
    shown = view.getViewData();
    await saveView(view, file);
    disk = await app.vault.read(file);
    if (disk !== shown) {
      // Obsidian passes over what is written from outside while it saves: its editor stays behind the file, and the next save
      // would write over those lines. The file has them all, so the change goes there, and the editor follows.
      if (view.getViewData() !== shown) return false;
    }
  }
  if (disk !== shown) {
    // This, or a note with Windows line endings: the editor does not hold them, and saving from it would change every line.
    await processNote(app, file, change);
    return true;
  }
  if (view.file?.path !== file.path) return writeNote(app, file, change);
  const { editor } = view;
  const before = editor.getValue();
  const hunks = hunksOf(before, change(before));
  if (hunks.length === 0) return true;
  editor.transaction({ changes: hunks.map((h) => ({ from: editor.offsetToPos(h.from), to: editor.offsetToPos(h.to), text: h.text })) }, 'keep-writing');
  const after = editor.getValue();
  // The person is told that nothing was written, and the next save must not make that untrue.
  const takeBack = (): void => {
    if (view.file?.path !== file.path) return;
    const back = takenBack(hunks, before, after, editor.getValue());
    if (back.length) editor.transaction({ changes: back.map((h) => ({ from: editor.offsetToPos(h.from), to: editor.offsetToPos(h.to), text: h.text })) }, 'keep-writing');
  };
  try {
    // Asked last, with nothing slow between the answer and the save: redrawing the editor took some milliseconds, and what
    // another program wrote in them was written over (5 of 50; 0 of 50 in 0.9.0).
    if (!(await isAsKnown(app, file))) {
      takeBack();
      return false;
    }
    await saveView(view, file);
  } catch (e) {
    takeBack();
    throw e;
  }
  return true;
}

/** Pure: what takes `hunks` out again, from a text that may have been typed in since. */
function takenBack(hunks: Hunk[], before: string, after: string, now: string): Hunk[] {
  const [typed] = hunk(after, now, 0);
  let moved = 0;
  return hunks.flatMap((h) => {
    const from = h.from + moved;
    const to = from + h.text.length;
    moved += h.text.length - (h.to - h.from);
    const text = before.slice(h.from, h.to);
    if (!typed || to <= typed.from) return [{ from, to, text }];
    const by = now.length - after.length;
    return from >= typed.to ? [{ from: from + by, to: to + by, text }] : [];
  });
}
