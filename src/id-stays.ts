// The id of a kept answer stays at the end of its paragraph, whatever its owner types there.
//
// Obsidian knows ` ^k1b2c3` as an id only when nothing follows it in the paragraph. The End key and a click right of the
// line put the cursor behind it, so the next words made it plain text: `river. ^k1b2c3 and more` (8 of 8, 2026-12-23),
// and every link to the answer found nothing. A word on the line below it does the same.
//
// Two rules, for ids that `kept` knows, and never for one that its owner is typing or changing (`hand`):
//  1. The cursor does not come to rest behind the id. It goes in front of it, so that typing, pasting and an input
//     method need no more. Only an arrow key may step through the id, or it could never pass.
//  2. A change that leaves the id anywhere but at the end of its paragraph takes the id along, in the same transaction:
//     one undo takes back both. While an input method builds a word nothing is moved; it is done when the word is ready.
//
// Whose change it is, Obsidian says itself (recorded 2026-12-24, ledgers/fifty/keep-writing/replay/0.12.0/dispatches.mjs):
// a key has a name (`input…`, `delete…`, `move…`). A template, a command and another plugin have none, or one of their own.
// What comes from the disk, another pane or a property is `set`, and must stay as it came, or two devices would answer
// each other without end.

import { ChangeSet, EditorSelection, EditorState, MapMode, Prec, StateEffect, StateField, Transaction } from '@codemirror/state';
import type { ChangeDesc, ChangeSpec, Extension, Line, Text, TransactionSpec } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { STARTS_A_BLOCK } from './blocks';

/** Whether the id that ends this line is one that the plugin keeps for an answer. */
export type Kept = (state: EditorState, line: Line, id: string) => boolean;

/** Before the blank and the `^`; after the last letter. */
interface IdAt { front: number; back: number }
/** An id, and where the paragraph it belongs to starts. */
interface Owned extends IdAt {
  start: number;
  /** The id with its `^`. Only where the note still has just this is a place the id's. */
  sign: string;
}
interface Hand {
  /** The `^` of an id that its owner is writing. */
  hand: number | null;
  /** An id that is out of place until the input method is done. */
  waiting: Owned | null;
}

const AT_END = /\s\^([A-Za-z0-9-]+)$/;
/** CodeMirror's names for the owner's own changes. */
const TYPED = ['input', 'delete', 'move'];
/** The names of what is not the owner's: Obsidian showing a file, this plugin, and the history. */
const CARRIED = ['set', 'keep-writing', 'undo', 'redo'];
const COMPOSED = 'input.type.compose';
/** CodeMirror ends a composition of its own 50 ms after the browser does. */
const WORD_READY_MS = 60;

const wait = StateEffect.define<Owned | null>();

const isKey = (tr: Transaction): boolean => TYPED.some((event) => tr.isUserEvent(event));
const isFromOutside = (tr: Transaction): boolean =>
  CARRIED.some((event) => tr.isUserEvent(event)) || tr.annotation(Transaction.remote) === true || tr.annotation(Transaction.addToHistory) === false;

/** A guard for ids must never stop a letter. This is a net and no repair: what it catches is a fault of this file. */
function orElse<T>(rule: () => T, instead: T): T {
  try {
    return rule();
  } catch (e) {
    console.error('[keep-writing] A block id could not be kept at the end of its paragraph.', e);
    return instead;
  }
}

const isBlank = (text: string): boolean => text.trim() === '';

/** The id at the end of a line as its owner is writing it: where its `^` is, when the cursor is in it or right behind. */
function underHand(state: EditorState): number | null {
  const { head } = state.selection.main;
  const line = state.doc.lineAt(head);
  const at = /(?:^|\s)(\^[A-Za-z0-9-]*)$/.exec(line.text);
  if (!at?.[1]) return null;
  const caret = line.to - at[1].length;
  return head > caret ? caret : null;
}

const field = StateField.define<Hand>({
  create: () => ({ hand: null, waiting: null }),
  update: (value, tr) => orElse(() => {
    let { hand, waiting } = value;
    if (tr.docChanged) {
      if (waiting) waiting = stillWaiting(waiting, tr);
      hand = null;
      if (isKey(tr)) {
        const caret = underHand(tr.state);
        // Its own letters were changed, not only what stands around it.
        if (caret !== null) tr.changes.iterChangedRanges((_from, _to, from, to) => { if (to >= caret && from <= tr.state.doc.lineAt(caret).to) hand = caret; });
      }
    } else if (tr.selection && underHand(tr.state) !== hand) hand = null;
    for (const effect of tr.effects) if (effect.is(wait)) waiting = effect.value;
    return hand === value.hand && waiting === value.waiting ? value : { hand, waiting };
  }, { hand: null, waiting: null }),
});

function idOn(state: EditorState, line: Line, kept: Kept): IdAt | null {
  const at = AT_END.exec(line.text);
  if (!at?.[1]) return null;
  const front = line.from + at.index;
  if (state.field(field, false)?.hand === front + 1) return null;
  return kept(state, line, at[1]) ? { front, back: line.to } : null;
}

/** A list sign alone on its line is one already: the blank behind it is typed next. */
const startsBlock = (text: string): boolean => STARTS_A_BLOCK.test(`${text} `);

/** Where the paragraph that ends with this id starts. */
function startOf(doc: Text, end: Line, front: number): number {
  let line = end;
  let text = end.text.slice(0, front - end.from);
  while (line.number > 1 && !startsBlock(text) && !isBlank(doc.line(line.number - 1).text)) {
    line = doc.line(line.number - 1);
    ({ text } = line);
  }
  return line.from;
}

/** Pure: where an id and its paragraph are after a change, or null when the place does not hold that id any more. */
function follow({ front, back, start, sign }: Owned, changes: ChangeDesc, after: Text): Owned | null {
  const was = back - sign.length;
  const caret = changes.mapPos(was, 1);
  if (after.sliceString(caret, caret + sign.length) !== sign) return null;
  // Its own blank, when that is still there and right before it: the Enter key takes it, and a new list item brings another.
  const blank = front < was && changes.mapPos(was, 1, MapMode.TrackBefore) !== null && changes.mapPos(was, -1) === caret;
  const now = blank ? caret - 1 : caret;
  return { front: now, back: caret + sign.length, start: Math.min(changes.mapPos(start, 1), now), sign };
}

/** An id that waits, after a change. Obsidian shows a sync as one replaced stretch, and a place in that says nothing: the id is looked for by its name. */
function stillWaiting(waiting: Owned, { changes, newDoc }: Transaction): Owned | null {
  const at = follow(waiting, changes, newDoc);
  if (at) return at;
  const all = [...newDoc.toString().matchAll(new RegExp(`(^|\\s)\\${waiting.sign}(?![A-Za-z0-9-])`, 'gm'))];
  const [one] = all;
  if (!one || all.length > 1) return null;
  const caret = one.index + (one[1]?.length ?? 0);
  const line = newDoc.lineAt(caret);
  const front = caret > line.from ? caret - 1 : caret;
  return { front, back: caret + waiting.sign.length, start: startOf(newDoc, line, front), sign: waiting.sign };
}

/** Pure: the changes that put an id back at the end of its paragraph, or null when it is there. */
function home(doc: Text, { front, back, start }: Owned): ChangeSpec[] | null {
  const on = doc.lineAt(front);
  const text = (n: number): string => {
    const line = doc.line(n);
    return n === on.number ? line.text.slice(0, front - line.from) + line.text.slice(back - line.from) : line.text;
  };
  let n = doc.lineAt(start).number;
  while (isBlank(text(n)) && n < on.number) n++;
  if (isBlank(text(n))) return null;
  while (n < doc.lines && !isBlank(text(n + 1)) && !startsBlock(text(n + 1)) && !(n + 1 !== on.number && AT_END.test(text(n + 1)))) n++;
  const { to } = doc.line(n);
  const id = doc.sliceString(front, back);
  if (n === on.number && back === to) return /\s/.test(doc.sliceString(Math.max(0, front - 1), front + 1)) ? null : [{ from: front, insert: ' ' }];
  return [{ from: front, to: back }, { from: to, insert: /^\s/.test(id) ? id : ` ${id}` }];
}

/**
 * The id whose paragraph this change touches, and where both are afterwards; null when there is none, or its owner changed
 * the id itself. What no key made counts only where the owner is: some plugins that share a note give no sign at all.
 */
function touched(tr: Transaction, kept: Kept): Owned | null {
  const { startState: { doc }, startState, changes, newDoc } = tr;
  const pending = startState.field(field, false)?.waiting;
  if (pending) return stillWaiting(pending, tr);
  const ownerIsAt = (from: number, to: number): boolean => startState.selection.ranges.some((r) => r.from <= to && r.to >= from);
  let found: Owned | null = null;
  changes.iterChangedRanges((from, to) => {
    // From the line above, because what is typed below can join the paragraph, to the end of the paragraph.
    const last = doc.lineAt(to).number;
    for (let n = Math.max(1, doc.lineAt(from).number - 1); !found && n <= doc.lines && (n <= last || !isBlank(doc.line(n).text)); n++) {
      const line = doc.line(n);
      const id = idOn(startState, line, kept);
      if (!id) continue;
      // One that was out of place before stays there: it is an old note, and nobody asked to repair it.
      const owned = { ...id, start: startOf(doc, line, id.front), sign: doc.sliceString(id.front, id.back).trimStart() };
      if (home(doc, owned)) continue;
      if (!isKey(tr) && !ownerIsAt(from, to) && !ownerIsAt(owned.start, owned.back)) continue;
      found = follow(owned, changes, newDoc);
    }
  });
  return found;
}

/** Rule 2. */
function takenAlong(tr: Transaction, kept: Kept): TransactionSpec[] | null {
  const at = touched(tr, kept);
  if (!at) return null;
  const changes = home(tr.newDoc, at);
  if (tr.isUserEvent(COMPOSED)) return changes ? [tr, { effects: wait.of(at), sequential: true }] : null;
  const done = tr.startState.field(field, false)?.waiting ? { effects: wait.of(null) } : {};
  // In front of the id, also when it comes to where the cursor is, or the line below went away.
  const back = ChangeSet.of(changes ?? [], tr.newDoc.length);
  const { head, empty } = tr.newSelection.main;
  if (!changes) {
    const behind = empty && head === at.back && tr.newSelection.ranges.length === 1;
    return behind || 'effects' in done ? [tr, { ...(behind ? { selection: { anchor: at.front } } : {}), ...done, sequential: true }] : null;
  }
  return [tr, { changes: back, selection: tr.newSelection.map(back, -1), sequential: true, ...done }];
}

/**
 * The Delete key in front of the id would take the blank before it. What its owner means is the end of the line. Not by
 * the name of the change: the browser can delete too, and CodeMirror then reads it from the page.
 */
function pastId(tr: Transaction, kept: Kept): Transaction | null {
  if (tr.startState.selection.ranges.length > 1) return null;
  const { startState: state } = tr;
  const { empty, head } = state.selection.main;
  const id = empty ? idOn(state, state.doc.lineAt(head), kept) : null;
  if (!id || id.front !== head) return null;
  let partly = false;
  tr.changes.iterChangedRanges((from, to, start, end) => { partly ||= from === head && to > from && to < id.back && start === end; });
  if (!partly) return null;
  return state.update({ changes: { from: id.back, to: Math.min(id.back + 1, state.doc.length) }, userEvent: 'delete.forward', scrollIntoView: true, filter: false });
}

/** Rule 1. */
function inFront(tr: Transaction, kept: Kept, downKey: boolean): TransactionSpec | null {
  const { startState, newSelection } = tr;
  let moved = false;
  const ranges = newSelection.ranges.map((range, i) => {
    if (!range.empty) return range;
    const line = startState.doc.lineAt(range.head);
    const id = idOn(startState, line, kept);
    // Behind it, or between its blank and its `^`, where a wrapped line can end. One step inside it is an arrow key.
    if (!id || (range.head !== id.back && range.head !== id.front + 1)) return range;
    const from = startState.selection.ranges[i]?.head ?? 0;
    if (from >= id.front && from < id.back && Math.abs(from - range.head) === 1) return range;
    // A long line can have the id in a row of its own. The down key goes there from the front, and must come past it.
    const down = downKey && from === id.front;
    if (down && line.number === startState.doc.lines) return range;
    moved = true;
    if (down) return EditorSelection.cursor(line.to + 1);
    return EditorSelection.cursor(id.front, range.assoc, range.bidiLevel ?? undefined, range.goalColumn);
  });
  return moved ? { selection: EditorSelection.create(ranges, newSelection.mainIndex), sequential: true } : null;
}

/** Whether an id is out of place until an input method is done. */
export const waits = (state: EditorState): boolean => !!state.field(field, false)?.waiting;

/** Pure: what brings the waiting id home when the word is ready, or null when none waits. */
export function wordReady(state: EditorState): TransactionSpec | null {
  const waiting = state.field(field, false)?.waiting;
  if (!waiting) return null;
  const changes = home(state.doc, waiting);
  const back = changes && ChangeSet.of(changes, state.doc.length);
  return { ...(back ? { changes: back, selection: state.selection.map(back, -1) } : {}), effects: wait.of(null), userEvent: 'input.type', filter: false };
}

/** For every editor: `kept` says which ids are the plugin's to keep. */
export function idStays(kept: Kept): Extension {
  // By the key itself: the name of the change is the same for a tap on a phone.
  let downKey = false;
  return [
    field,
    EditorState.transactionFilter.of((tr) => orElse<Transaction | TransactionSpec[]>(() => {
      if (!tr.docChanged) {
        const selection = tr.selection ? inFront(tr, kept, downKey) : null;
        return selection ? [tr, selection] : tr;
      }
      if (isFromOutside(tr)) return tr;
      // An input method builds a word at this moment, and another plugin writes: the word is first.
      if (!isKey(tr)) return tr.startState.field(field, false)?.waiting ? tr : takenAlong(tr, kept) ?? tr;
      const instead = pastId(tr, kept);
      return takenAlong(instead ?? tr, kept) ?? instead ?? tr;
    }, tr)),
    Prec.highest(EditorView.domEventHandlers({
      keydown: (e) => {
        downKey = e.key === 'ArrowDown';
        // The cursor moves before this.
        if (downKey) window.setTimeout(() => { downKey = false; }, 0);
      },
      compositionend: (_e, view) => {
        window.setTimeout(() => {
          const done = view.composing || view.compositionStarted ? null : wordReady(view.state);
          if (done) view.dispatch(done);
        }, WORD_READY_MS);
      },
    })),
  ];
}
