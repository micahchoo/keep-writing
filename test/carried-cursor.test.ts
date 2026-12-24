// Where the cursor of an open editor is after Obsidian showed it a changed note.

import { describe, expect, test } from 'bun:test';
import { EditorState, Transaction } from '@codemirror/state';
import { carriedCursor, notUndone } from '../src/carried-cursor';

const LINK = 'answers:\n  - "[[Bank/lab#^b1]]"\n';
const BEFORE = '---\na: 1\n---\nThe lamp fell\n\nTail.\n';
const AFTER = `---\na: 1\n${LINK}---\nThe lamp fell ^k1b2c3\n\nTail.\n`;

/** The text as it is and `|` for the cursor, changed the way Obsidian shows a changed file: one stretch. */
function shown(before: string, after: string, event = 'set'): string {
  const at = before.indexOf('|');
  const doc = before.replace('|', '');
  let head = 0;
  while (head < Math.min(doc.length, after.length) && doc[head] === after[head]) head++;
  let tail = 0;
  while (tail < Math.min(doc.length, after.length) - head && doc.at(-1 - tail) === after.at(-1 - tail)) tail++;
  const start = EditorState.create({ doc, selection: { anchor: at } });
  const insert = after.slice(head, after.length - tail);
  const typed = event.startsWith('input') ? { selection: { anchor: head + insert.length } } : {};
  const tr = start.update({ changes: { from: head, to: doc.length - tail, insert }, userEvent: event, ...typed });
  const cursor = carriedCursor(tr)?.main.head ?? tr.state.selection.main.head;
  return `${after.slice(0, cursor)}|${after.slice(cursor)}`;
}

describe('after an id and a link came in as one stretch', () => {
  test.each(['set', 'redo', 'keep-writing'])('at the end of the words: before the id (%s)', (event) => {
    expect(shown(BEFORE.replace('fell', 'fell|'), AFTER, event)).toBe(AFTER.replace('fell', 'fell|'));
  });
  test('in the words: the same letter', () => {
    expect(shown(BEFORE.replace('lamp', 'la|mp'), AFTER)).toBe(AFTER.replace('lamp', 'la|mp'));
  });
  test('words typed in the other pane came with it: still before the id', () => {
    const after = AFTER.replace('fell', 'fell down one');
    expect(shown(BEFORE.replace('fell', 'fell|'), after)).toMatch(/fell[^^]*\| ?.*\^k1b2c3/);
  });
  test('the last line of a note', () => {
    expect(shown('The lamp|', `---\n${LINK}---\nThe lamp ^k1b2c3`)).toEndWith('The lamp| ^k1b2c3');
  });
  test('on the first character: after the properties', () => {
    expect(shown('|The lamp', `---\n${LINK}---\nThe lamp ^k1b2c3`)).toEndWith('---\n|The lamp ^k1b2c3');
  });
});

describe('after an undo in another pane took them out again', () => {
  test('at the end of the words: still there', () => {
    expect(shown(AFTER.replace('fell', 'fell|'), BEFORE)).toBe(BEFORE.replace('fell', 'fell|'));
  });
  test('in the words, the only properties gone too', () => {
    expect(shown(`---\n${LINK}---\nThe la|mp ^k1b2c3`, 'The lamp')).toBe('The la|mp');
  });
});

test('a note that is opened keeps the cursor Obsidian gives it', () => {
  expect(shown('|', AFTER)).toBe(`|${AFTER}`);
});

describe('what the owner does is left alone', () => {
  test('the cursor was after the id already', () => {
    const after = AFTER.replace('a: 1', 'a: 2');
    expect(shown(AFTER.replace('k1b2c3', 'k1b2c3|'), after)).toBe(after.replace('k1b2c3', 'k1b2c3|'));
  });
  test.each(['input.type', 'input.paste'])('an id they write themselves (%s)', (event) => {
    expect(shown('The lamp|', 'The lamp ^k1b2c3', event)).toBe('The lamp ^k1b2c3|');
  });
  test('properties they write themselves', () => {
    expect(shown('|', '---\na: 1\n---\n', 'input.paste')).toBe('---\na: 1\n---\n|');
  });
});

describe('a graduation is no step for undo in one note alone', () => {
  const inHistory = (doc: string, insert: string, userEvent: string) =>
    EditorState.create({ doc, extensions: [notUndone] }).update({ changes: { from: 0, to: doc.length, insert }, userEvent }).annotation(Transaction.addToHistory) !== false;
  const OUT = '---\ngraduated-asks: {"a": 1}\n---\nTwo.\n';
  test('when Obsidian shows it from the file', () => {
    expect(inHistory('One.\nTwo.\n', OUT, 'set')).toBe(false);
    expect(inHistory(OUT, 'One.\nTwo.\n', 'set')).toBe(false);
  });
  test('but what another program wrote is, and what the owner does to the property', () => {
    expect(inHistory(OUT, OUT.replace('Two', 'Three'), 'set')).toBe(true);
    expect(inHistory(OUT, 'Two.\n', 'delete.selection')).toBe(true);
  });
});
