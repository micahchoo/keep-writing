// Writing into a note that is open: only what changes is changed, so the
// cursor and what is being typed stay whole.

import { describe, expect, test } from 'bun:test';
import { MarkdownView } from 'obsidian';
import type { TFile } from 'obsidian';
import { ensureSourceBlockId } from '../src/blocks';
import { carriedEnd, hunksOf, staysWritten, writeNote } from '../src/note-write';
import { withAnswer } from '../src/links';
import { Refused } from '../src/refusal';
import { refOf } from '../src/refs';
import { fakeVault } from './fake-vault';

const A = 'Sittings/a.md';
const link = (text: string) => withAnswer(text, { path: 'Bank/lab', blockId: 'b1' });

/** A note open in an editor that is `typed` ahead of the disk. The cursor is an offset, and stays before what is put in at it. */
function open(disk: string, shown = disk.replace(/\r\n/g, '\n'), cursor = shown.length) {
  const v = fakeVault({ [A]: disk });
  const state = { text: shown, cursor, saves: 0, fails: false, outside: null as string | null };
  const file = v.file(A);
  const editor = {
    getValue: () => state.text,
    getCursor: () => state.cursor,
    setCursor: (at: number) => { state.cursor = at; },
    offsetToPos: (n: number) => n,
    posToOffset: (n: number) => n,
    transaction: ({ changes }: { changes: { from: number; to: number; text: string }[] }) => {
      for (const c of [...changes].reverse()) {
        if (state.cursor > c.to || (state.cursor === c.to && c.to > c.from)) state.cursor += c.text.length - (c.to - c.from);
        state.text = state.text.slice(0, c.from) + c.text + state.text.slice(c.to);
      }
    },
  };
  const view = Object.assign(new (MarkdownView as unknown as new () => MarkdownView)(), {
    file, editor, getMode: () => 'source', getViewData: () => state.text,
    save: async () => {
      state.saves++;
      if (state.fails) {
        await new Promise((r) => setTimeout(r, 5));
        throw new Error('EACCES');
      }
      await v.app.vault.process(file, () => state.outside ?? state.text);
    },
  });
  Object.assign(v.app.workspace, { getActiveViewOfType: () => view });
  const type = (words: string) => {
    state.text = state.text.slice(0, state.cursor) + words + state.text.slice(state.cursor);
    state.cursor += words.length;
  };
  return { v, file: file as TFile, state, type };
}

const answer = (o: ReturnType<typeof open>, text = 'The lamp.') =>
  ensureSourceBlockId(o.v.app, { file: o.file, ref: refOf(o.file), text, selectionSnapshot: { selected: text, block: text, anchorFirst: true } }, (c) => c.split('\n').findIndex((l) => l.startsWith('The lamp')), link);

describe('an id and a link in one write', () => {
  test.each(['The lamp.', '---\nmood: 1\n---\nThe lamp.'])('typing goes on before the id: %j', async (text) => {
    const o = open(text);
    const { blockId } = await answer(o);
    o.type(' And a stamp.');
    expect(o.state.text).toEndWith(`---\nThe lamp. And a stamp. ^${blockId}`);
    expect(o.v.text(A)).toContain('answers:\n  - "[[Bank/lab#^b1]]"\n---');
  });
  test('words typed while it is under way stay whole, and the id goes after them', async () => {
    const o = open('The lamp.\n\nMore.\n', 'The lamp. It is\n\nMore.\n', 15);
    const { blockId } = await answer(o);
    o.type(' broken');
    expect(o.state.text).toEndWith(`The lamp. It is broken ^${blockId}\n\nMore.\n`);
  });
  test('Obsidian passed over a write from outside, and the editor is behind the file: the change goes into the file, and nothing in it is lost', async () => {
    const o = open('The lamp.\n', 'The lamp. It\n', 12);
    o.state.outside = 'Phone.\n\nThe lamp. It\n';
    expect(await writeNote(o.v.app, o.file, link)).toBe(true);
    expect(o.v.text(A)).toBe('---\nanswers:\n  - "[[Bank/lab#^b1]]"\n---\nPhone.\n\nThe lamp. It\n');
  });
  test('the file cannot be saved: the open note is as it was, so no later save writes what was refused', async () => {
    const o = open('The lamp.\n', 'The lamp.\n', 9);
    o.state.fails = true;
    await expect(writeNote(o.v.app, o.file, link)).rejects.toThrow(new Refused('a could not be saved: EACCES'));
    expect(o.state.text).toBe('The lamp.\n');
    expect(o.state.cursor).toBe(9);
  });
  test('unsaved words, and the file cannot be saved: it says why too', async () => {
    const o = open('The lamp.\n', 'The lamp. It\n', 12);
    o.state.fails = true;
    await expect(writeNote(o.v.app, o.file, link)).rejects.toThrow(new Refused('a could not be saved: EACCES'));
  });
  test('an error in code is not a file that cannot be saved', async () => {
    const o = open('The lamp.\r\n');
    const e = await writeNote(o.v.app, o.file, () => { throw new TypeError('x is undefined'); }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(TypeError);
  });
  test('the file cannot be saved, and there was typing meanwhile: the words stay', async () => {
    const o = open('The lamp.\n', 'The lamp.\n', 9);
    o.state.fails = true;
    const write = writeNote(o.v.app, o.file, link);
    while (o.state.saves === 0) await Promise.resolve();
    o.type(' Lit');
    await expect(write).rejects.toThrow('EACCES');
    expect(o.state.text).toBe('The lamp. Lit\n');
  });
  test('written from outside, and Obsidian has not seen it yet: waited for, not written over', async () => {
    const o = open('The lamp.\n', 'The lamp. It\n', 12);
    await o.v.app.vault.process(o.file, () => 'Phone.\n\nThe lamp.\n');
    Object.assign(o.v.app.vault.adapter, { stat: async () => ({ mtime: 5, size: 19 }) });
    setTimeout(() => {
      Object.assign(o.file.stat, { mtime: 5, size: 19 });
      o.state.text = 'Phone.\n\nThe lamp. It\n';
    }, 60);
    expect(await writeNote(o.v.app, o.file, link)).toBe(true);
    expect(o.v.text(A)).toEndWith('---\nPhone.\n\nThe lamp. It\n');
  });
  test('written from outside, and Obsidian does not see it: refused', async () => {
    const o = open('The lamp.\n', 'The lamp. It\n', 12);
    Object.assign(o.v.app.vault.adapter, { stat: async () => ({ mtime: 5, size: 19 }) });
    expect(await writeNote(o.v.app, o.file, link)).toBe(false);
    expect(o.state.saves).toBe(0);
  });
  test('written from outside while the editor is changed: refused, and the change is taken out again', async () => {
    const o = open('The lamp.\n', 'The lamp.\n', 9);
    Object.assign(o.v.app.vault.adapter, { stat: async () => (o.state.text === 'The lamp.\n' ? { mtime: 0, size: 0 } : { mtime: 5, size: 19 }) });
    expect(await writeNote(o.v.app, o.file, link)).toBe(false);
    expect(o.state.saves).toBe(0);
    expect(o.state.text).toBe('The lamp.\n');
  });
  test('Windows line endings stay', async () => {
    const o = open('The lamp.\r\n\r\nMore.\r\n');
    const { blockId } = await answer(o);
    expect(o.v.text(A)).toBe(`---\r\nanswers:\r\n  - "[[Bank/lab#^b1]]"\r\n---\r\nThe lamp. ^${blockId}\r\n\r\nMore.\r\n`);
    expect(o.v.writes).toHaveLength(1);
    expect(o.state.saves).toBe(0);
  });
});

describe('the end of a line, carried into a text typed in since', () => {
  const was = 'One.\nThe lamp.\n\nTwo.';
  test.each([
    ['nothing typed', was, 'The lamp.'],
    ['above', `Zero.\n${was}`, 'The lamp.'],
    ['below', `${was} More.`, 'The lamp.'],
    ['in the line', was.replace('The', 'The old'), 'The old lamp.'],
    ['at its end', was.replace('lamp.', 'lamp. It is'), 'The lamp. It is'],
    ['a new line after it', was.replace('lamp.', 'lamp.\n\nThen'), 'The lamp.'],
  ])('%s', (_, now, line) => {
    const at = carriedEnd(was, 14, now) as number;
    expect(now.slice(0, at).split('\n').at(-1)).toBe(line);
    expect(now[at]).toBe('\n');
  });
  test('its end taken away: null', () => {
    expect(carriedEnd(was, 14, 'One.\nThe key')).toBeNull();
  });
});

test('one stretch in the properties and one in the body, and no more', () => {
  const before = '---\na: 1\n---\nThe lamp.\n\nTwo.\n';
  const after = '---\na: 1\nb: 2\n---\nThe lamp. ^k1\n\nTwo.\n';
  expect(hunksOf(before, after).map((h) => h.text)).toEqual(['b: 2\n', ' ^k1']);
  expect(hunksOf('x', '---\na: 1\n---\nx')).toEqual([{ from: 0, to: 0, text: '---\na: 1\n---\n' }]);
  expect(hunksOf(before, before)).toEqual([]);
});

test('put back to the old text a moment after the write: not called written', async () => {
  const v = fakeVault({ [A]: 'new' });
  const check = staysWritten(v.app, v.file(A), (text) => text === 'new');
  setTimeout(() => void v.app.vault.process(v.file(A), () => 'old'), 30);
  expect(await check).toBe(false);
  await v.app.vault.process(v.file(A), () => 'new');
  expect(await staysWritten(v.app, v.file(A), (text) => text === 'new')).toBe(true);
});
