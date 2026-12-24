// The cursor of every editor that shows a note the plugin has changed.
//
// Obsidian shows a changed file in each other editor of the note as ONE
// replaced stretch, from the first character that differs to the last. A link
// in the properties and an id at the end of the words are one such stretch. A
// cursor in it goes to its start, in the properties, and a cursor at the end
// of the words goes to its end, after the id. Redo does the same in the
// editor where the change was made. What was typed next came after the id, and
// the id was one no more: `The lamp ^k1 And a stamp.` (52 of 52 with the note
// in two panes, 2026-12-23).
//
// So there is one rule, for every editor and every way the change comes in: a
// cursor stays with the words it was with. Only the owner's own typing,
// deleting and moving are left alone.

import { EditorSelection, EditorState, Transaction } from '@codemirror/state';
import type { Text } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { RECORD } from './graduation-record';
import { hunksOf, isWholeNow } from './note-write';

/** An id as the plugin writes it (refs.ts#newBlockId), at the end of a line. */
const OWN_ID = /\s\^[a-z0-9]{6}$/;
const IDS = /\s\^[a-z0-9]{6}(?:\n|$)/;

/** How a change comes in that is not the owner's hand: Obsidian showing a file, this plugin, and the history. */
const CARRIED = ['set', 'keep-writing', 'redo'];

const idBefore = (state: EditorState, head: number): string | null => {
  const line = state.doc.lineAt(head);
  return OWN_ID.exec(state.sliceDoc(line.from, head))?.[0] ?? null;
};

/** Whether an id, or the first properties of the note, came in or went out with this change. The rest is Obsidian's to show, and so is a note it opens. */
function movesOurs(tr: Transaction): boolean {
  const { doc } = tr.startState;
  if (doc.length === 0) return false;
  let ours = false;
  tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
    ours ||= [doc.sliceString(from, to), inserted.toString()].some((text) => IDS.test(text) || (from === 0 && text.startsWith('---\n')));
  });
  return ours;
}

const isCarried = (tr: Transaction): boolean => tr.docChanged && CARRIED.some((event) => tr.isUserEvent(event)) && movesOurs(tr);

/** Where a place in `before` is in `after`. What is put in at it comes after it, except the properties at the top. */
function carried(before: string, after: string, at: number): number {
  let moved = 0;
  for (const h of hunksOf(before, after)) {
    if (at < h.from || (at === h.from && h.from > 0)) break;
    if (at < h.to) return h.from + moved + Math.min(at - h.from, h.text.length);
    moved += h.text.length - (h.to - h.from);
  }
  return at + moved;
}

/** Pure: the selection as it must be after this change, or null when it is right. */
export function carriedCursor(tr: Transaction): EditorSelection | null {
  if (!isCarried(tr)) return null;
  const { startState, state } = tr;
  const old = startState.selection;
  if (old.ranges.length !== state.selection.ranges.length) return null;
  let wrong = false;
  let texts: [string, string] | null = null;
  const ranges = state.selection.ranges.map((range, i) => {
    const was = old.ranges[i];
    if (!was?.empty || !range.empty || !tr.changes.touchesRange(was.head)) return range;
    texts ??= [startState.doc.toString(), state.doc.toString()];
    let head = carried(...texts, was.head);
    const id = idBefore(state, head);
    if (id !== null && idBefore(startState, was.head) !== id) head -= id.length;
    wrong ||= head !== range.head;
    return EditorSelection.cursor(head);
  });
  return wrong ? EditorSelection.create(ranges, state.selection.mainIndex) : null;
}

/**
 * Puts the cursor right at once, before the next key. It also marks the change
 * as a step of its own to undo: typing within half a second of it was one step
 * with it, and one undo took back both. A selection in the history ends a step.
 *
 * Not while an input method builds a word, unless the cursor is wrong: a
 * selection from us ends the word there, and its first letters came twice
 * (28 of 60, 2026-12-23). The history joins the rest of that word anyway.
 */
export const carryCursor = EditorView.updateListener.of(({ view, transactions }) => {
  const tr = transactions.filter((t) => t.docChanged).at(-1);
  if (!tr || !isCarried(tr)) return;
  const right = carriedCursor(tr);
  if (right || !view.compositionStarted) view.dispatch({ selection: right ?? view.state.selection });
});

/** The line of the properties that says what left this note, or came back to it. */
const RECORD_AT = new RegExp(`^${RECORD}:.*(?:\\n[ \\t]+.*)*`, 'm');

/**
 * A graduation, and its way back, change several notes. An undo in one of them
 * would put the words back while the Piece has them too, or take them out of
 * the only note that has them. So they are no step in the history: undo goes on
 * to what was typed before. The way back is the command.
 */
export function isWhole(tr: Transaction): boolean {
  if (!tr.docChanged) return false;
  if (isWholeNow()) return true;
  if (!tr.isUserEvent('set')) return false;
  const recordIn = (doc: Text): string | undefined => RECORD_AT.exec(doc.toString())?.[0];
  return recordIn(tr.startState.doc) !== recordIn(tr.newDoc);
}

export const notUndone = EditorState.transactionExtender.of((tr) => (isWhole(tr) ? { annotations: Transaction.addToHistory.of(false) } : null));
