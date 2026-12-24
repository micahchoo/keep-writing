// Writing on at the end of a kept answer: its id stays at the end of its paragraph. The whole of Obsidian's part (which
// answer is kept) is asks.ts's; here every id but `own…` is the plugin's.
import { describe, expect, spyOn, test } from 'bun:test';
import { EditorSelection, EditorState, Text, Transaction } from '@codemirror/state';
import type { ChangeSet, TransactionSpec } from '@codemirror/state';
import { idStays, waits, wordReady } from '../src/id-stays';

const kept = (_s: EditorState, _l: unknown, id: string) => !id.startsWith('own');
const open = (text: string): EditorState => EditorState.create({ doc: text.replace('|', ''), selection: { anchor: text.indexOf('|') }, extensions: idStays(kept) });
const shown = (s: EditorState): string => `${s.sliceDoc(0, s.selection.main.head)}|${s.sliceDoc(s.selection.main.head)}`;
const type = (s: EditorState, text: string, userEvent = 'input.type'): EditorState => s.update({ ...s.replaceSelection(text), userEvent } as TransactionSpec).state;
const keys = (s: EditorState, text: string): EditorState => [...text].reduce((now, key) => type(now, key, key === '\n' ? 'input' : 'input.type'), s);
const go = (s: EditorState, at: number): EditorState => s.update({ selection: { anchor: at }, userEvent: 'select' }).state;
/** Obsidian's End key gives its change no name; an arrow key is `select`, a click `select.pointer`. */
const end = (s: EditorState): EditorState => s.update({ selection: { anchor: s.doc.lineAt(s.selection.main.head).to } }).state;
const del = (s: EditorState, from: number, to: number, userEvent: string): EditorState => s.update({ changes: { from, to }, userEvent }).state;
const backspace = (s: EditorState): EditorState => del(s, s.selection.main.head - 1, s.selection.main.head, 'delete.backward');
const deleteKey = (s: EditorState): EditorState => del(s, s.selection.main.head, s.selection.main.head + 1, 'delete.forward');

const KEPT = 'By the ri|ver. ^k1b2c3\n\n## Closing\n';

describe('the cursor goes in front of the id', () => {
  test('by End or a click', () => expect(shown(end(open(KEPT)))).toBe('By the river.| ^k1b2c3\n\n## Closing\n'));
  test('and End once more leaves it there', () => expect(shown(end(end(open(KEPT))))).toBe('By the river.| ^k1b2c3\n\n## Closing\n'));
  test('also from a click between its blank and the sign', () => expect(shown(go(open(KEPT), 14))).toBe('By the river.| ^k1b2c3\n\n## Closing\n'));
  test('but an arrow key steps through it', () => {
    let s = end(open(KEPT));
    for (let i = 0; i < 9; i++) s = go(s, s.selection.main.head + 1);
    expect(shown(s)).toStartWith('By the river. ^k1b2c3\n|');
  });
  test('and a selection to the end of the line has the id in it', () => {
    const s = open(KEPT);
    expect(s.update({ selection: EditorSelection.single(0, 21) }).state.selection.main.to).toBe(21);
  });
});

describe('what is typed at the end comes in front of the id', () => {
  test.each([
    ['words', ' and more', 'By the river. and more| ^k1b2c3\n\n## Closing\n'],
    ['Hindi', ' और भी', 'By the river. और भी| ^k1b2c3\n\n## Closing\n'],
    ['Arabic', ' ثم عدنا', 'By the river. ثم عدنا| ^k1b2c3\n\n## Closing\n'],
    ['one break', '\n', 'By the river. ^k1b2c3\n|\n\n## Closing\n'],
    ['a line more', '\nAnd more', 'By the river.\nAnd more| ^k1b2c3\n\n## Closing\n'],
    ['a paragraph more', '\n\nAnd more', 'By the river. ^k1b2c3\n\nAnd more|\n\n## Closing\n'],
    ['a list below', '\n- one\n- two', 'By the river. ^k1b2c3\n- one\n- two|\n\n## Closing\n'],
    ['a line more, then a paragraph', '\nmore\n\nend', 'By the river.\nmore ^k1b2c3\n\nend|\n\n## Closing\n'],
  ])('%s', (_name, text, want) => {
    expect(shown(keys(end(open(KEPT)), text))).toBe(want);
    // Also as one paste, and from right behind the id, where the arrow keys lead.
    expect(shown(type(end(open(KEPT)), text, 'input.paste'))).toBe(want);
    const behind = go(go(open(KEPT), 20), 21);
    expect(shown(behind)).toStartWith('By the river. ^k1b2c3|');
    expect(shown(keys(behind, text))).toBe(want);
    expect(shown(type(behind, text, 'input.paste'))).toBe(want);
  });
  test('on the empty line below it, and taken away again', () => {
    const s = type(go(open(KEPT), 22), 'm');
    expect(shown(s)).toBe('By the river.\nm| ^k1b2c3\n## Closing\n');
    expect(shown(backspace(s))).toBe('By the river. ^k1b2c3\n|\n## Closing\n');
  });
  test('between the blank and the id', () => {
    const s = go(go(open(KEPT), 13), 14);
    expect(shown(type(s, 'x'))).toBe('By the river. x| ^k1b2c3\n\n## Closing\n');
    expect(shown(keys(s, ' and'))).toBe('By the river.  and| ^k1b2c3\n\n## Closing\n');
    expect(shown(backspace(s))).toBe('By the river.| ^k1b2c3\n\n## Closing\n');
  });
  test('the next item of a list, whose sign brings a blank of its own', () => {
    const s = end(open('- by the ri|ver ^k1b2c3\n'));
    const at = s.selection.main.head;
    expect(shown(s.update({ changes: { from: at, to: at + 1, insert: '\n- ' }, selection: { anchor: at + 3 }, userEvent: 'input' }).state)).toBe('- by the river ^k1b2c3\n- |\n');
  });
  test('a break as the editor makes it, which takes the blank with it', () => {
    const s = end(open(KEPT));
    const at = s.selection.main.head;
    expect(shown(s.update({ changes: { from: at, to: at + 1, insert: '\n' }, selection: { anchor: at + 1 }, userEvent: 'input' }).state)).toBe('By the river. ^k1b2c3\n|\n\n## Closing\n');
  });
});

describe('Backspace and Delete', () => {
  test('Backspace at the end takes a letter of the words', () => expect(shown(backspace(end(open(KEPT))))).toBe('By the river| ^k1b2c3\n\n## Closing\n'));
  test('Delete at the end joins the line below, and leaves the id', () => {
    expect(shown(deleteKey(end(open(KEPT))))).toBe('By the river.| ^k1b2c3\n## Closing\n');
    expect(shown(deleteKey(end(open('By the ri|ver. ^k1b2c3\n- next'))))).toBe('By the river.|- next ^k1b2c3');
    expect(shown(deleteKey(end(open('By the ri|ver. ^k1b2c3'))))).toBe('By the river.| ^k1b2c3');
  });
  test('Delete as the browser does it, which has another name', () => {
    const s = end(open(KEPT));
    expect(shown(del(s, 13, 14, 'input.type'))).toBe('By the river.| ^k1b2c3\n## Closing\n');
  });
  test('Backspace on the line below joins it in front of the id', () => {
    const s = open('By the river. ^k1b2c3\n\n|Next one.');
    expect(shown(backspace(s))).toBe('By the river.\n|Next one. ^k1b2c3');
    expect(shown(backspace(backspace(s)))).toBe('By the river.|Next one. ^k1b2c3');
  });
  test('the id can be taken out: letter by letter, or with the line', () => {
    let s = go(go(open(KEPT), 20), 21);
    for (let i = 0; i < 8; i++) s = backspace(s);
    expect(shown(s)).toBe('By the river.|\n\n## Closing\n');
    expect(del(end(open(KEPT)), 13, 21, 'delete.forward').doc.line(1).text).toBe('By the river.');
  });
});

test('an id that was out of place before is left where it is', () => {
  expect(shown(keys(open('By the| river. ^k1b2c3\nmore\n'), 'se'))).toBe('By these| river. ^k1b2c3\nmore\n');
});

describe('an id of the owner', () => {
  test('is left alone', () => expect(shown(end(open('By the ri|ver. ^own123')))).toBe('By the river. ^own123|'));
  test('is typed letter by letter, though each is an id already', () => {
    expect(shown(keys(open('By the river.|'), ' ^abc-defgh1'))).toBe('By the river. ^abc-defgh1|');
    expect(shown(keys(open('By the river.|'), ' ^abc def'))).toBe('By the river. ^abc def|');
  });
  test('put in the place of the old one', () => {
    let s = go(go(open(KEPT), 20), 21);
    for (let i = 0; i < 3; i++) s = backspace(s);
    expect(shown(keys(s, 'xyz9'))).toBe('By the river. ^k1bxyz9|\n\n## Closing\n');
  });
});

describe('an input method', () => {
  const compose = 'input.type.compose';
  test('in front of the id needs nothing', () => {
    expect(shown(type(type(end(open(KEPT)), 'न', `${compose}.start`), 'ी', compose))).toBe('By the river.नी| ^k1b2c3\n\n## Closing\n');
  });
  test('behind it, or below, is left alone until the word is ready', () => {
    const below = type(go(open(KEPT), 22), 'न', `${compose}.start`);
    expect(shown(below)).toBe('By the river. ^k1b2c3\nन|\n## Closing\n');
    expect(shown(type(type(below, 'ी', compose), ' '))).toBe('By the river.\nनी | ^k1b2c3\n## Closing\n');
  });
});

test('several cursors, and what is no typing of the owner', () => {
  const two = EditorState.create({ doc: 'One. ^a1a1a1\n\nTwo. ^b2b2b2', selection: { anchor: 0 }, extensions: [idStays(kept), EditorState.allowMultipleSelections.of(true)] });
  const at = two.update({ selection: EditorSelection.create([EditorSelection.cursor(12), EditorSelection.cursor(26)]) }).state;
  expect(type(at, '!').doc.toString()).toBe('One.! ^a1a1a1\n\nTwo.! ^b2b2b2');
  const s = open(KEPT);
  expect(s.update({ changes: { from: 21, insert: ' x' }, userEvent: 'set' }).state.doc.line(1).text).toBe('By the river. ^k1b2c3 x');
});

/**
 * Any order of keys at the end of an answer and below it, against the same text with no id in it, where a key does what it
 * always does. The id must then stand at the end of the paragraph that begins with `W`, and nowhere else.
 */
function wandering(seed: number, extension = idStays(kept)): string | null {
  let x = (seed * 2654435761) >>> 0 || 1;
  const random = (n: number): number => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; };
  const pick = <T>(all: T[]): T => all[random(all.length)]!;
  let plain = `W river.\n\n${pick(['Next.', '- one\n- two', '## Closing', ''])}\n`;
  let state = EditorState.create({ doc: plain.replace('river.', 'river. ^k1b2c3'), extensions: extension });
  let at = 0;
  const log: string[] = [];
  const paragraphEnd = (): number => {
    let to = plain.indexOf('\n');
    while (to >= 0) {
      const next = plain.slice(to + 1).split('\n')[0]!;
      if (!next.trim() || /^\s*([-*+] |\d+[.)] |>|#{1,6} |```|\|)/.test(`${next} `)) return to;
      const end = plain.indexOf('\n', to + 1);
      if (end < 0) return plain.length;
      to = end;
    }
    return plain.length;
  };
  /** A place in the plain text as a place in the note. */
  const inNote = (p: number): number => (p > paragraphEnd() ? p + 8 : p);
  for (let i = 0; i < 30; i++) {
    const op = pick(['End', 'End', 'below', 'after', 'type', 'type', 'type', 'type', 'space', 'Enter', 'Enter', 'paste', 'Backspace', 'Backspace', 'Delete', 'item']);
    if (op === 'End' || op === 'below' || op === 'after') {
      at = op === 'End' ? paragraphEnd() : Math.min(plain.length, op === 'below' ? paragraphEnd() + 1 : paragraphEnd() + 1 + random(8));
      const line = state.doc.lineAt(inNote(at));
      state = op === 'End' ? state.update({ selection: { anchor: line.to } }).state : go(state, inNote(at));
    } else {
      const text = op === 'type' ? pick(['a', 'ü', 'क', 'ب', '-', '.']) : op === 'space' ? ' ' : op === 'Enter' ? '\n' : op === 'item' ? '\n- ' : op === 'paste' ? pick(['two words', 'one\n\ntwo', 'one\ntwo', '\n\n', '- x\n- y']) : '';
      if (at < 3) continue;
      if (op === 'Backspace') { if (at < 9) continue; plain = plain.slice(0, at - 1) + plain.slice(at); at--; state = backspace(state); }
      else if (op === 'Delete') { if (at >= plain.length) continue; plain = plain.slice(0, at) + plain.slice(at + 1); state = deleteKey(state); }
      else { plain = plain.slice(0, at) + text + plain.slice(at); at += text.length; state = type(state, text, op === 'paste' ? 'input.paste' : 'input.type'); }
    }
    log.push(op);
    const want = `${plain.slice(0, paragraphEnd())} ^k1b2c3${plain.slice(paragraphEnd())}`;
    if (state.doc.toString() !== want) return `seed ${seed}, ${log.join(', ')}: ${JSON.stringify(state.doc.toString())}, not ${JSON.stringify(want)}`;
    if (state.selection.main.head !== inNote(at)) return `seed ${seed}, ${log.join(', ')}: the cursor is at ${state.selection.main.head}, not ${inNote(at)}: ${JSON.stringify(shown(state))}`;
  }
  return null;
}

describe('words that come in without a key: a template, a command, another plugin', () => {
  const TEXT = '\n\n## Log\n\nFirst entry.\n';
  const WANT = `By the river. ^k1b2c3${TEXT}\n\n## Closing\n`;
  const at = 'By the river.'.length;
  /** Obsidian gives none of them a name; another plugin can give its own. */
  test.each([['no name', undefined], ['a name of its own', 'my-plugin'], ['Obsidian for a footnote', 'full']])('%s: the id stays with the answer, in one step of undo', (_name, userEvent) => {
    const s = open('By the river.| ^k1b2c3\n\n## Closing\n');
    const tr = s.update({ ...s.replaceSelection(TEXT), userEvent });
    expect(shown(tr.state)).toBe(WANT.replace('entry.\n', 'entry.\n|'));
    expect(tr.changes.invert(s.doc).apply(tr.state.doc).toString()).toBe(s.doc.toString());
  });
  test('with the cursor left where it was', () => {
    const s = open('By the river.| ^k1b2c3\n\n## Closing\n');
    expect(s.update({ changes: { from: at, insert: TEXT } }).state.doc.toString()).toBe(WANT);
  });
  test('words put in behind the id, or on the line below it', () => {
    const s = open('By the river.| ^k1b2c3\n\n## Closing\n');
    expect(s.update({ changes: { from: 21, insert: ' and more' } }).state.doc.line(1).text).toBe('By the river. and more ^k1b2c3');
    const below = go(s, 22);
    expect(below.update(below.replaceSelection('Rain.')).state.doc.toString()).toBe('By the river.\nRain. ^k1b2c3\n## Closing\n');
  });
  test('a line written anew keeps the id that it brings, or has none', () => {
    const s = open('By the river.| ^k1b2c3\n\n## Closing\n');
    for (const line of ['By the sea. ^k1b2c3', 'By the sea.']) expect(s.update({ changes: { from: 0, to: 21, insert: line } }).state.doc.line(1).text).toBe(line);
  });
  test('an answer that the cursor is not in is left as the other plugin wrote it', () => {
    const s = open('By the river. ^k1b2c3\n\n## Clo|sing\n');
    expect(s.update({ changes: { from: at, insert: TEXT } }).state.doc.toString()).toBe(`By the river.${TEXT} ^k1b2c3\n\n## Closing\n`);
  });
});

/** All that is not the owner's here must stay byte for byte: Obsidian names it `set`, for the disk, another pane and a property. */
describe('what comes from outside is not touched', () => {
  test.each<[string, Partial<TransactionSpec>]>([
    ['the disk, or the note in another pane', { userEvent: 'set' }],
    ['this plugin', { userEvent: 'keep-writing' }],
    ['undo', { userEvent: 'undo' }],
    ['redo', { userEvent: 'redo' }],
    ['another person in the same note', { annotations: Transaction.remote.of(true) }],
    ['what no undo takes back', { annotations: Transaction.addToHistory.of(false) }],
  ])('%s', (_name, how) => {
    const s = open('By the river.| ^k1b2c3\n\n## Closing\n');
    for (const [from, insert] of [[13, '\n\nRain.'], [21, ' more'], [22, 'Rain.'], [13, ' x']] as const) {
      expect(s.update({ changes: { from, insert }, ...how }).state.doc.toString()).toBe(s.doc.replace(from, from, Text.of(insert.split('\n'))).toString());
    }
  });
});

describe('a sync while an input method builds a word', () => {
  const compose = 'input.type.compose';
  const NOTE = 'mood: calm\n\nBy the river. ^k1b2c3\n|\n\nTail.\n';
  test('a stretch around the id is replaced: every key still works, and the id comes home', () => {
    let s = type(open(NOTE), 'न', `${compose}.start`);
    const text = s.doc.toString().replace('calm', 'calm, later').replace('Tail', 'Synced.\nTail');
    s = s.update({ changes: { from: 6, to: s.doc.length - 5, insert: text.slice(6, -5) }, userEvent: 'set' }).state;
    expect(s.doc.toString()).toBe(text);
    s = go(s, text.indexOf('न') + 1);
    expect(shown(keys(s, 'a b'))).toBe('mood: calm, later\n\nBy the river.\nनa b| ^k1b2c3\n\nSynced.\nTail.\n');
  });
  test('and the id is gone, or there twice: it is let go of', () => {
    for (const id of ['', ' ^k1b2c3\nmore\n\nAgain. ^k1b2c3']) {
      let s = type(open(NOTE), 'न', `${compose}.start`);
      const text = `mood: sad\n\nBy the sea.${id}\nन\n\nTail.\n`;
      s = s.update({ changes: { from: 0, to: s.doc.length, insert: text }, userEvent: 'set' }).state;
      s = go(s, s.doc.length);
      expect(keys(s, 'ab').doc.toString()).toBe(`${text}ab`);
    }
  });
});

/**
 * A guard for ids must never stop a letter. Any note, any order of changes, an id that waits for an input method at any
 * of them: nothing throws, what was typed is there, what came from outside is as it came, and the waiting ends.
 */
function besieged(seed: number): string | null {
  let x = (seed * 2654435761) >>> 0 || 1;
  const random = (n: number): number => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; };
  const pick = <T>(all: T[]): T => all[random(all.length)]!;
  const PARTS = ['One.', 'Two. ^k1b2c3', 'Three. ^k9z8y7', '', '', '- item', '- item ^k5a5b5', '> quote', '## Head', '^k1b2c3', ' ', '```', '| a |', 'Own. ^own1', '---', ' ^', 'x ^k1b2c3 y'];
  const note = (): string => Array.from({ length: random(9) }, () => pick(PARTS)).join('\n');
  let state = EditorState.create({ doc: note(), extensions: [idStays(kept), EditorState.allowMultipleSelections.of(true)] });
  const place = (): number => random(state.doc.length + 1);
  const log: string[] = [];
  let letters = 0;
  /** As the history does it: the change turned round, past every filter. */
  let last: ChangeSet | null = null;
  const does = (spec: TransactionSpec): void => {
    const tr = state.update(spec);
    if (tr.docChanged) last = tr.changes.invert(state.doc);
    ({ state } = tr);
    // CodeMirror alone: a selection of letters inside a replaced stretch gets its ends crossed, and the next key throws.
    if (state.selection.ranges.some((r) => r.from > r.to)) state = go(state, 0);
  };
  try {
    for (let i = 0; i < 25; i++) {
      const op = pick(['go', 'go', 'type', 'type', 'compose', 'compose', 'compose', 'Enter', 'delete', 'set', 'set', 'all', 'undo', 'redo', 'cursors', 'plugin', 'ready']);
      log.push(op);
      const before = state.doc.toString();
      if (op === 'go') state = state.update({ selection: { anchor: place(), head: random(4) ? undefined : place() }, userEvent: pick(['select', 'select.pointer', undefined]) }).state;
      else if (op === 'cursors') state = state.update({ selection: EditorSelection.create([place(), place(), place()].map((p) => EditorSelection.cursor(p))) }).state;
      else if (op === 'type' || op === 'compose' || op === 'plugin') {
        // A letter that is nowhere else, so that it can be counted.
        const letter = String.fromCodePoint(0x4e00 + letters++);
        const cursors = state.selection.ranges.length;
        const text = op === 'plugin' ? pick([`\n\n${letter}`, `${letter}\n\n`, letter]) : letter;
        does({ ...state.replaceSelection(text), userEvent: op === 'type' ? 'input.type' : op === 'compose' ? 'input.type.compose' : undefined });
        if (state.doc.toString().split(letter).length - 1 !== cursors) return `seed ${seed}, ${log.join(', ')}: ${letter} was typed at ${cursors} cursors: ${JSON.stringify(state.doc.toString())}`;
        if (op === 'type' && waits(state)) return `seed ${seed}, ${log.join(', ')}: the id still waits after a plain letter`;
      } else if (op === 'Enter') does({ ...state.replaceSelection('\n'), userEvent: 'input' });
      else if (op === 'delete') { const from = place(); does({ changes: { from, to: Math.min(state.doc.length, from + 1 + random(12)) }, userEvent: pick(['delete.backward', 'delete.forward', 'delete.cut']) }); }
      else if (op === 'set' || op === 'all') {
        const from = op === 'all' ? 0 : place();
        const to = op === 'all' ? before.length : from + random(before.length - from + 1);
        const insert = pick([note(), before.slice(from, to), `${before.slice(from, to)}\nSynced.`, '']);
        does({ changes: { from, to, insert }, userEvent: 'set' });
        if (state.doc.toString() !== before.slice(0, from) + insert + before.slice(to)) return `seed ${seed}, ${log.join(', ')}: what came from outside was changed`;
      } else if (op === 'undo' || op === 'redo') { if (last) does({ changes: last, userEvent: op, filter: false }); }
      else {
        const done = wordReady(state);
        if (done) does(done);
        if (waits(state)) return `seed ${seed}, ${log.join(', ')}: the id still waits after the word was ready`;
      }
    }
  } catch (e) {
    return `seed ${seed}, ${log.join(', ')}: ${String(e)}`;
  }
  return null;
}

test('any note, any changes: no letter is stopped, and nothing from outside is changed', () => {
  // The net around the filter must not be what makes this true.
  const said = spyOn(console, 'error').mockImplementation(() => undefined);
  const from = Number(process.env.KW_SEED ?? 1) * 100_000;
  const wrong: string[] = [];
  for (let seed = from; seed < from + Number(process.env.KW_WALKS ?? 3000); seed++) {
    const fault = besieged(seed) ?? (said.mock.calls.length ? `seed ${seed}: caught by the net: ${String(said.mock.calls[0]?.[1])}` : null);
    if (fault) { wrong.push(fault); break; }
  }
  said.mockRestore();
  expect(wrong).toEqual([]);
});

test('the net: when the rule itself fails, the letter still goes in, and it is said once in the console', () => {
  const said = spyOn(console, 'error').mockImplementation(() => undefined);
  const s = EditorState.create({ doc: 'By the river. ^k1b2c3', selection: { anchor: 13 }, extensions: idStays(() => { throw new Error('no'); }) });
  expect(keys(s, 'abc').doc.toString()).toBe('By the river.abc ^k1b2c3');
  expect(said).toHaveBeenCalled();
  said.mockRestore();
});

test('3000 random walks: the text is as without an id, and the id ends its paragraph', () => {
  const from = Number(process.env.KW_SEED ?? 1) * 100_000;
  for (let seed = from; seed < from + Number(process.env.KW_WALKS ?? 3000); seed++) expect(wandering(seed)).toBe(null);
});
test('the walks see a plugin that does nothing', () => {
  const seen = Array.from({ length: 50 }, (_, i) => wandering(i + 1, [])).filter(Boolean);
  expect(seen.length).toBeGreaterThan(45);
});
