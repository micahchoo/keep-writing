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

const linesOf = (text: string): string[] => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];

/** Lines before times lines after that are still compared one by one: two million take some 10 ms. */
const MOST_COMPARED = 2_000_000;

/**
 * Pure: the changes apart from each other, line by line. The questions of a
 * thread can stand far apart. As one stretch, all between them was put in anew:
 * undo then did not know what the owner had typed there (2026-12-23).
 */
function hunksByLine(before: string, after: string, at: number): Hunk[] {
  const [one] = hunk(before, after, 0);
  if (!one) return [];
  const all = [{ ...one, from: one.from + at, to: one.to + at }];
  if (!before.slice(one.from, one.to).includes('\n') && !one.text.includes('\n')) return all;
  const start = one.from && before.lastIndexOf('\n', one.from - 1) + 1;
  const a = linesOf(before.slice(start));
  const b = linesOf(after.slice(start));
  while (a.length && b.length && a.at(-1) === b.at(-1)) {
    a.pop();
    b.pop();
  }
  if (a.length * b.length > MOST_COMPARED) return all;
  // same[i][j]: the most lines that a from i and b from j have in common, in order.
  const wide = b.length + 1;
  const same = new Uint32Array((a.length + 1) * wide);
  const common = (i: number, j: number): number => same[i * wide + j] ?? 0;
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) same[i * wide + j] = a[i] === b[j] ? common(i + 1, j + 1) + 1 : Math.max(common(i + 1, j), common(i, j + 1));
  }
  const out: Hunk[] = [];
  let [i, j, from] = [0, 0, start + at];
  while (i < a.length || j < b.length) {
    let [gone, come] = ['', ''];
    while ((i < a.length || j < b.length) && (i >= a.length || j >= b.length || a[i] !== b[j])) {
      if (j >= b.length || (i < a.length && common(i + 1, j) >= common(i, j + 1))) gone += a[i++] ?? '';
      else come += b[j++] ?? '';
    }
    out.push(...hunk(gone, come, from));
    from += gone.length;
    while (i < a.length && j < b.length && a[i] === b[j]) {
      from += a[i]?.length ?? 0;
      i++;
      j++;
    }
  }
  return out;
}

/** Pure: what changed, in the properties and in the body apart. */
export function hunksOf(before: string, after: string): Hunk[] {
  const [a, b] = [getFrontMatterInfo(before).contentStart, getFrontMatterInfo(after).contentStart];
  return [...hunk(before.slice(0, a), after.slice(0, b), 0), ...hunksByLine(before.slice(a), after.slice(b), a)];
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
 * after it, and one look said "kept" of an answer that was gone again.
 */
export async function staysWritten(app: App, file: TFile, holds: (text: string) => boolean): Promise<boolean> {
  if (!(await standsNow(app, file, holds, false))) return false;
  await new Promise((resolve) => { window.setTimeout(resolve, CONFIRM_MS); });
  return standsNow(app, file, holds);
}

/** Whether the note holds this at this moment: on disk, and in an open editor, which is what the next save writes. */
export async function standsNow(app: App, file: TFile, holds: (text: string) => boolean, inEditor = true): Promise<boolean> {
  const isThere = (text: string): boolean => {
    try {
      return holds(text);
    } catch {
      return false; // Read in the middle of another program's write.
    }
  };
  if (!isThere(await app.vault.read(file))) return false;
  const view = inEditor ? openView(app, file) : null;
  return view?.getMode() !== 'source' || isThere(view.getViewData());
}

/** Every pane that shows this note, the active one first: two panes can each hold words the other has not seen. */
export function openViews(app: App, file: TFile): MarkdownView[] {
  const { workspace } = app;
  const views = new Set([workspace.getActiveViewOfType(MarkdownView), ...workspace.getLeavesOfType('markdown').map((leaf) => leaf.view)]);
  return [...views].filter((v): v is MarkdownView => v instanceof MarkdownView && v.file?.path === file.path);
}

/** Every note that is in a pane: its words can be ahead of what Obsidian's index says. */
export function openNotes(app: App): Set<string> {
  return new Set(app.workspace.getLeavesOfType('markdown').flatMap(({ view }) => (view instanceof MarkdownView && view.file ? [view.file.path] : [])));
}

/** The first of them, whose editor a change is made in. */
export function openView(app: App, file: TFile): MarkdownView | null {
  return openViews(app, file)[0] ?? null;
}

/** Obsidian needs a moment to see what another program wrote; more than this is not that. */
const SEEN_TRIES = 20;
const SEEN_MS = 25;
/** Most of the time it sees it by itself. */
const TELL_EACH = 4;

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

/** A read that took longer than this says what the note was, and not what it is: something else had the turn meanwhile. */
const QUICK_MS = 5;
const QUICKLY_WITHIN_MS = 200;

/** The note on disk, read with nothing slow between the reading and the answer. A disk that is always slow gives its last answer. */
async function readNow(app: App, file: TFile): Promise<string> {
  const begun = performance.now();
  for (;;) {
    const since = performance.now();
    const text = await app.vault.read(file);
    const now = performance.now();
    if (now - since <= QUICK_MS || now - begun > QUICKLY_WITHIN_MS) return text;
  }
}

/**
 * The file as this editor last read or wrote it: what Obsidian merges against. While a note is still being opened it is the
 * text of the note that was there before, though the pane has the new name already. Not in the published types: undefined
 * when it is not there, and then an editor is believed.
 */
const baseOf = (view: MarkdownView): string | null | undefined => (view as { lastSavedData?: string | null }).lastSavedData;

/** Whether this editor holds the note that its pane is named for. Obsidian keeps what it read last, so on a slow disk this does not read again. */
export async function hasLoaded(app: App, view: MarkdownView): Promise<boolean> {
  const { file } = view;
  if (!file || baseOf(view) === undefined) return true;
  const read = await app.vault.cachedRead(file).catch(() => null);
  return view.file === file && baseOf(view) === read;
}

/** The text of a note as its owner sees it: what is typed and not saved yet counts. A pane that is still being filled says nothing. */
export async function textNow(app: App, file: TFile): Promise<string> {
  for (let i = 0; i < SEEN_TRIES; i++) {
    const view = openView(app, file);
    if (!view) break;
    if (await hasLoaded(app, view)) return view.getViewData();
    await new Promise((resolve) => { window.setTimeout(resolve, SEEN_MS); });
  }
  return app.vault.cachedRead(file);
}

/** Whether every editor of the note has seen all that is on disk, so that a save now writes over nothing. Asked last before a save. */
async function hasSeenAll(app: App, file: TFile): Promise<boolean> {
  if (!(await isAsKnown(app, file))) return false;
  const disk = await readNow(app, file);
  return inSource(app, file).every((v) => baseOf(v) === undefined || baseOf(v) === disk);
}

/**
 * Wait until they have. Obsidian passes over what another program writes while it saves the same note, and its editor stays
 * behind the file until the next write from outside: its own next save then writes over those lines. Told once more that the
 * file changed, it reads it and merges, as it does at any other moment.
 */
async function allSeen(app: App, file: TFile): Promise<boolean> {
  for (let i = 1; i <= SEEN_TRIES; i++) {
    if (await hasSeenAll(app, file)) return true;
    if (i % TELL_EACH === 0 && (await isAsKnown(app, file))) app.vault.trigger('modify', file);
    await new Promise((resolve) => { window.setTimeout(resolve, SEEN_MS); });
  }
  return false;
}

/** Pure: a disk that is full, a file that is read-only or gone. The owner reads why, whatever was being written. */
export const notSaved = (file: TFile, e: unknown): Refused =>
  e instanceof Refused ? e : new Refused(`${file.basename} could not be saved: ${e instanceof Error ? e.message : String(e)}`);

const inSource = (app: App, file: TFile): MarkdownView[] => openViews(app, file).filter((v) => v.getMode() === 'source');

/** Obsidian shows what is typed in one pane in the others some 10 ms later. */
const ALIKE_TRIES = 20;
const ALIKE_MS = 5;

const areAlike = (app: App, file: TFile): boolean => new Set(inSource(app, file).map((v) => v.getViewData())).size < 2;

/** Wait until every editor of the note has the same words. */
async function alike(app: App, file: TFile): Promise<boolean> {
  for (let i = 0; i < ALIKE_TRIES; i++) {
    if (areAlike(app, file)) return true;
    await new Promise((resolve) => { window.setTimeout(resolve, ALIKE_MS); });
  }
  return false;
}

/**
 * Save every editor of the note, all in one step. When only one was saved,
 * Obsidian merged the file into another that had unsaved words, and compared
 * both with what that one had saved last: words that were in both came twice
 * (27 of 120, 2026-12-23). `known` is a text that one of them may be ahead of:
 * the one that is ahead is written last.
 */
async function saveNow(app: App, file: TFile, known?: string): Promise<void> {
  const views = inSource(app, file).sort((a, b) => Number(b.getViewData() === known) - Number(a.getViewData() === known));
  try {
    await Promise.all(views.map((v) => v.save()));
  } catch (e) {
    throw notSaved(file, e);
  }
}

/**
 * Save what is in the editors of a note. False when they do not get to the same words, or do not get to see what is on
 * disk: then nothing is saved here, and Obsidian does it. Until 0.16.0 the disk was not looked at, and a line that a sync
 * wrote in that moment was written over (8 of 60).
 */
export async function saveEditors(app: App, file: TFile): Promise<boolean> {
  if (!(await alike(app, file)) || !(await allSeen(app, file)) || !areAlike(app, file)) return false;
  await saveNow(app, file);
  return true;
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

/** A change of several notes at once: exact to the byte, and no step to undo in one of them. */
export const WHOLE = 'keep-writing.whole';
let whole = false;

/** Whether the change that the editor is taking in now is such a one. The editor hands on a name for a change and nothing else, and the name is needed for `set`. */
export const isWholeNow = (): boolean => whole;

/**
 * Put these stretches in the editor. Obsidian passes a change through its own
 * rules first, unless it is named `set`: it numbers lists again, and it drops,
 * without a word, a change that makes the properties shorter while the cursor
 * is near the top of the words (2026-12-23). So a whole change is always a
 * `set`, and any other one is when it was dropped.
 *
 * Obsidian does not tell its own view of a `set`. The form with the properties
 * then kept the old ones, and wrote all of them back at the next edit in it:
 * the record of a graduation was gone (2 of 2, 2026-12-23). And it tells other
 * panes of any change only some 10 ms later. So all of them are told here, but
 * for a pane that has a letter which the others have not: it would be gone.
 */
function put(app: App, file: TFile, view: MarkdownView, hunks: Hunk[], as: string): void {
  const { editor } = view;
  const before = editor.getValue();
  const canTell = areAlike(app, file);
  const changes = hunks.map((h) => ({ from: editor.offsetToPos(h.from), to: editor.offsetToPos(h.to), text: h.text }));
  whole = as === WHOLE;
  try {
    if (!whole) editor.transaction({ changes }, as);
    if (whole || editor.getValue() === before) editor.transaction({ changes }, 'set');
    if (canTell) app.workspace.trigger('quick-preview', file, editor.getValue());
    else view.setViewData(editor.getValue(), false);
  } finally {
    whole = false;
  }
}

/**
 * Change a note and save it. `change` gets the text as it is at that moment and
 * may refuse by throwing; then nothing is written. False when the note was
 * being written from outside in the same moment: nothing is written, and the
 * caller may try again. `as` is `WHOLE` for a change of several notes.
 */
export async function writeNote(app: App, file: TFile, change: (text: string) => string, as: string = 'keep-writing'): Promise<boolean> {
  const view = openView(app, file);
  if (view?.getMode() !== 'source') {
    await processNote(app, file, change);
    return true;
  }
  if (!(await outsideSeen(app, file)) || !(await alike(app, file))) return false;
  let shown = view.getViewData();
  let disk = await app.vault.read(file);
  if (disk !== shown && asShown(disk) !== shown) {
    // The editor is ahead by what was typed since the last save.
    if (!(await allSeen(app, file))) return false;
    if (!areAlike(app, file)) return writeNote(app, file, change, as);
    shown = view.getViewData();
    await saveNow(app, file);
    disk = await app.vault.read(file);
    if (disk !== shown) {
      // Obsidian passes over what is written from outside while it saves: its editor stays behind the file, and the next save
      // would write over those lines. The file has them all, so the change goes there, and the editor follows.
      if (view.getViewData() !== shown) return false;
      await processNote(app, file, change);
      return true;
    }
  }
  if (view.file?.path !== file.path) return writeNote(app, file, change, as);
  const { editor } = view;
  const before = editor.getValue();
  const isPlain = disk === shown;
  // A letter came into another pane since; or into this one, with Windows line endings, and only a save makes one text of the two.
  if (!areAlike(app, file) || (!isPlain && asShown(disk) !== before)) return writeNote(app, file, change, as);
  // Through the file those line endings would stay. But Obsidian merges letters typed meanwhile into such a file line by line,
  // and the note stood there twice (16 of 90, 2026-12-23). One letter typed by a person makes them plain too.
  const hunks = hunksOf(before, isPlain ? change(before) : asShown(change(disk)));
  if (hunks.length === 0) return true;
  put(app, file, view, hunks, as);
  const after = editor.getValue();
  // The person is told that nothing was written, and the next save must not make that untrue.
  const takeBack = (): void => {
    if (view.file?.path !== file.path) return;
    const back = takenBack(hunks, before, after, editor.getValue());
    if (back.length) put(app, file, view, back, as);
  };
  try {
    // Asked last, with nothing slow between the answer and the save: redrawing the editor took some milliseconds, and what
    // another program wrote in them was written over (5 of 50; 0 of 50 in 0.9.0). The words themselves are read: Obsidian
    // knows the new time of a file some milliseconds before its editor has the new words (6 of 200, 2026-12-24).
    // But when another save of this editor was quicker, our words are there, and taking them back would undo that one.
    const isKnown = await isAsKnown(app, file);
    const now = await readNow(app, file);
    const isOurs = [after, editor.getValue()].includes(asShown(now));
    if (!isOurs && (!isKnown || now !== disk)) {
      takeBack();
      return false;
    }
    await saveNow(app, file, after);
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
