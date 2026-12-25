// Writing into a note that is open: only what changes is changed, so the
// cursor and what is being typed stay whole.

import { describe, expect, test } from 'bun:test';
import { MarkdownView } from 'obsidian';
import type { TFile } from 'obsidian';
import { ensureSourceBlockId } from '../src/blocks';
import { insertFirstAsk } from '../src/asks';
import { WHOLE, carriedEnd, hunksOf, saveEditors, staysWritten, writeNote, textNow } from '../src/note-write';
import { withAnswer } from '../src/links';
import { Refused } from '../src/refusal';
import { refOf } from '../src/refs';
import { fakeVault, mulberry32 } from './fake-vault';

const A = 'Sittings/a.md';
const link = (text: string) => withAnswer(text, { path: 'Bank/lab', blockId: 'b1' });

/** A note open in an editor that is `typed` ahead of the disk. The cursor is an offset, and stays before what is put in at it. */
function open(disk: string, shown = disk.replace(/\r\n/g, '\n'), cursor = shown.length) {
  const v = fakeVault({ [A]: disk });
  const state = { text: shown, cursor, saves: 0, fails: false, outside: null as string | null, form: shown };
  const file = v.file(A);
  const editor = {
    getValue: () => state.text,
    getCursor: () => state.cursor,
    setCursor: (at: number) => { state.cursor = at; },
    offsetToPos: (n: number) => n,
    posToOffset: (n: number) => n,
    transaction: ({ changes }: { changes: { from: number; to: number; text: string }[] }, event?: string) => {
      for (const c of [...changes].reverse()) {
        if (state.cursor > c.to || (state.cursor === c.to && c.to > c.from)) state.cursor += c.text.length - (c.to - c.from);
        state.text = state.text.slice(0, c.from) + c.text + state.text.slice(c.to);
      }
      // Obsidian does not tell its own view of a change named `set`: the form that shows the properties stays as it was.
      if (event !== 'set') state.form = state.text;
    },
  };
  const view = Object.assign(new (MarkdownView as unknown as new () => MarkdownView)(), {
    file, editor, getMode: () => 'source', getViewData: () => state.text, setViewData: (text: string) => { state.form = text; },
    save: async () => {
      state.saves++;
      if (state.fails) {
        await new Promise((r) => setTimeout(r, 5));
        throw new Error('EACCES');
      }
      await v.app.vault.process(file, () => state.outside ?? state.text);
    },
  });
  Object.assign(v.app.workspace, { getActiveViewOfType: () => view, trigger: (_: string, __: TFile, text: string) => view.setViewData(text, false) });
  const type = (words: string) => {
    state.text = state.text.slice(0, state.cursor) + words + state.text.slice(state.cursor);
    state.cursor += words.length;
  };
  return { v, file: file as TFile, state, type, view };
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
  test('Obsidian knows of the write from outside, and its editor does not show it yet: refused, and nothing is written over', async () => {
    const o = open('The lamp.\n', 'The lamp.\n', 9);
    const { transaction } = o.view.editor as unknown as { transaction: (...a: unknown[]) => void };
    let first = true;
    Object.assign(o.view.editor, { transaction: (...a: unknown[]) => {
      transaction(...a);
      if (first) void o.v.app.vault.process(o.file, () => 'Phone.\n\nThe lamp.\n');
      first = false;
    } });
    expect(await writeNote(o.v.app, o.file, link)).toBe(false);
    expect(o.v.text(A)).toBe('Phone.\n\nThe lamp.\n');
    expect(o.state.text).toBe('The lamp.\n');
  });
  test.each(['The lamp.\n', 'The lamp.\r\n'])('Obsidian saves the editor by itself directly after the change: it is written, and not taken back (%j)', async (disk) => {
    const o = open(disk, 'The lamp.\n', 9);
    const { transaction } = o.view.editor as unknown as { transaction: (...a: unknown[]) => void };
    let first = true;
    Object.assign(o.view.editor, { transaction: (...a: unknown[]) => {
      transaction(...a);
      if (first) void o.v.app.vault.process(o.file, () => o.state.text);
      first = false;
    } });
    const wanted = link('The lamp.\n');
    expect(await writeNote(o.v.app, o.file, link)).toBe(true);
    expect([o.v.text(A), o.state.text]).toEqual([wanted, wanted]);
  });
  test('Windows line endings: Obsidian never merges the file into the editor, so what is typed meanwhile stands once', async () => {
    const o = open('The lamp.\r\n\r\nMore.\r\n');
    const { process } = o.v.app.vault;
    o.v.app.vault.process = async (file, change) => {
      const text = await process.call(o.v.app.vault, file, change);
      expect(text).toBe(o.state.text);
      return text;
    };
    const { blockId } = await answer(o);
    expect(o.v.text(A)).toBe(`---\nanswers:\n  - "[[Bank/lab#^b1]]"\n---\nThe lamp. ^${blockId}\n\nMore.\n`);
  });
  test('Windows line endings in a note that is not open stay', async () => {
    const v = fakeVault({ [A]: 'The lamp.\r\n' });
    await writeNote(v.app, v.file(A), link);
    expect(v.text(A)).toBe('---\r\nanswers:\r\n  - "[[Bank/lab#^b1]]"\r\n---\r\nThe lamp.\r\n');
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

describe('a change in several places of the body', () => {
  const put = (text: string, hunks: ReturnType<typeof hunksOf>) => [...hunks].reverse().reduce((t, h) => t.slice(0, h.from) + h.text + t.slice(h.to), text);

  test('what stands between the places is not put in anew', () => {
    const before = 'top\n\none\n\nkept words\n\ntwo\n\nend\n';
    const hunks = hunksOf(before, 'top\n\nkept words\n\nend\n');
    expect(put(before, hunks)).toBe('top\n\nkept words\n\nend\n');
    const kept = before.indexOf('kept');
    expect(hunks.every((h) => h.to <= kept || h.from >= kept + 'kept words'.length)).toBe(true);
    expect(hunks).toHaveLength(2);
  });

  test('any two texts: the changes make the one into the other', () => {
    const random = mulberry32(11);
    const lines = ['a\n', 'b\n', '\n', 'a b\n', 'नदी 🌊\n', '---\n', 'x\r\n'];
    const text = () => Array.from({ length: Math.floor(random() * 9) }, () => lines[Math.floor(random() * lines.length)]).join('') + (random() < 0.3 ? 'end' : '');
    for (let i = 0; i < 5000; i++) {
      const [a, b] = [text(), text()];
      const hunks = hunksOf(a, b);
      expect(put(a, hunks)).toBe(b);
      expect(hunks.every((h, n) => n === 0 || h.from >= (hunks[n - 1]?.to ?? 0))).toBe(true);
    }
  });

  test('a note of 40 000 lines does not hold the app', () => {
    const long = Array.from({ length: 40_000 }, (_, i) => `line ${i}\n`).join('');
    const start = performance.now();
    expect(put(long, hunksOf(long, `new\n${long}end\n`))).toBe(`new\n${long}end\n`);
    expect(performance.now() - start).toBeLessThan(500);
  });
});

test('Obsidian drops a change that shortens the properties: it is put in all the same', async () => {
  const text = '---\na: 1\nb: 2\n---\nThe lamp.';
  const o = open(text);
  const view = o.v.app.workspace.getActiveViewOfType(MarkdownView)!;
  const { transaction } = view.editor;
  const names: (string | undefined)[] = [];
  view.editor.transaction = (tx, name) => {
    names.push(name);
    if (name === 'set') transaction(tx);
  };
  expect(await writeNote(o.v.app, o.file, (t) => t.replace('b: 2\n', ''))).toBe(true);
  expect(o.v.text(A)).toBe('---\na: 1\n---\nThe lamp.');
  // Lists are numbered again in any change that is not a `set`, so one of several notes is never tried another way.
  expect(await writeNote(o.v.app, o.file, (t) => t.replace('a: 1', 'a: 2'), WHOLE)).toBe(true);
  expect(names).toEqual(['keep-writing', 'set', 'set']);
});

test('after a change of several notes, the form with the properties shows them as they are now: it writes all of them at the next edit', async () => {
  const o = open('---\na: 1\n---\nx\n');
  await writeNote(o.v.app, o.file, (t) => t.replace('a: 1', 'a: 1\nrecord: yes'), WHOLE);
  expect(o.state.form).toBe('---\na: 1\nrecord: yes\n---\nx\n');
});

/**
 * Two panes with one note, as Obsidian 1.13.3 has them (TextFileView): what is typed in one is shown in the other some 10 ms
 * later. A pane with unsaved words merges a file that was written elsewhere into them, by what it saved last itself; the
 * same words on both sides come twice then.
 */
function twoPanes(disk: string) {
  const v = fakeVault({ [A]: disk });
  const file = v.file(A) as TFile;
  const plain = (text: string) => text.replace(/\r\n/g, '\n');
  let merges = 0;
  const panes = [0, 1].map(() => {
    const p = { text: plain(disk), last: disk, dirty: false, saving: false, data: plain(disk) };
    const editor = {
      getValue: () => p.text, offsetToPos: (n: number) => n,
      transaction: ({ changes }: { changes: { from: number; to: number; text: string }[] }) => {
        for (const c of [...changes].reverse()) p.text = p.text.slice(0, c.from) + c.text + p.text.slice(c.to);
      },
    };
    const save = async () => {
      p.dirty = false;
      if (p.last === p.text) return;
      p.last = p.text;
      p.saving = true;
      const { text } = p;
      await v.app.vault.process(file, () => text);
      p.saving = false;
    };
    const view = Object.assign(new (MarkdownView as unknown as new () => MarkdownView)(), { file, editor, getMode: () => 'source', getViewData: () => p.text, setViewData: (text: string) => { p.text = text; }, save });
    return { p, view };
  });
  const show = (text: string) => { for (const { p } of panes) p.text = p.data = text; };
  const { process } = v.app.vault;
  let queue = Promise.resolve();
  // One write after the other, and each takes a moment.
  v.app.vault.process = async (f, change) => {
    const turn = queue;
    let end = (): void => {};
    queue = new Promise((resolve) => { end = resolve; });
    await turn;
    await new Promise((resolve) => setTimeout(resolve, 1));
    const text = await process.call(v.app.vault, f, change);
    setTimeout(end, 0);
    for (const { p } of panes) {
      if (p.saving || p.last === text) continue;
      const base = p.last;
      p.last = text;
      if (p.dirty && p.text !== text && p.text !== base) merges++;
      else p.text = p.data = plain(text);
    }
    return text;
  };
  Object.assign(v.app.workspace, { getActiveViewOfType: () => panes[0]!.view, getLeavesOfType: () => panes.map(({ view }) => ({ view })), trigger: (_: string, __: TFile, text: string) => show(text) });
  const type = (n: number, words: string) => {
    const { p } = panes[n]!;
    p.text += words;
    p.dirty = true;
    setTimeout(() => { if (p.data !== p.text) show(p.text); }, 10);
  };
  return { v, file, panes, type, merges: () => merges };
}

describe('the note is open in two panes', () => {
  test.each([['before it', 0], ['a moment before it', 9], ['long before it', 30]])('letters typed in the second pane %s stand once in the file and in both panes, and nothing is merged', async (_, wait) => {
    for (const disk of ['The lamp.\n', 'The lamp.\r\n']) {
      const o = twoPanes(disk);
      o.type(1, 'Lit');
      await new Promise((r) => setTimeout(r, wait));
      expect(await writeNote(o.v.app, o.file, link)).toBe(true);
      await new Promise((r) => setTimeout(r, 20));
      const text = '---\nanswers:\n  - "[[Bank/lab#^b1]]"\n---\nThe lamp.\nLit';
      expect([o.merges(), o.v.text(A), ...o.panes.map(({ p }) => p.text)]).toEqual([0, text, text, text]);
    }
  });
  test('letters typed in either pane while it is saved', async () => {
    for (const pane of [0, 1]) for (let when = 0; when < 40; when++) {
      const o = twoPanes('The lamp.\n');
      const write = writeNote(o.v.app, o.file, link);
      for (let i = 0; i < when; i++) await Promise.resolve();
      o.type(pane, 'Lit');
      expect(await write).toBe(true);
      await new Promise((r) => setTimeout(r, 20));
      await Promise.all(o.panes.map(({ view }) => view.save()));
      const text = '---\nanswers:\n  - "[[Bank/lab#^b1]]"\n---\nThe lamp.\nLit';
      expect([pane, when, o.merges(), o.v.text(A), ...o.panes.map(({ p }) => p.text)]).toEqual([pane, when, 0, text, text, text]);
    }
  });
  test('refused at the last moment, with a letter in the second pane that the first has not yet: the letter stays', async () => {
    const o = twoPanes('The lamp.\n');
    let looks = 0;
    // The last look finds that another program wrote the note.
    Object.assign(o.v.app.vault.adapter, { stat: async () => {
      if (!o.panes[0]!.p.text.includes('answers')) return { mtime: 0, size: 0 };
      if (looks++ === 0) o.type(1, 'Lit');
      return { mtime: 5, size: 19 };
    } });
    expect(await writeNote(o.v.app, o.file, link)).toBe(false);
    expect(looks).toBe(1);
    expect(o.panes[1]!.p.text).toEndWith('The lamp.\nLit');
  });
});

describe('Obsidian passed over what a sync wrote', () => {
  test('the editor is told, reads it, and only then is it saved: the line stays, and the change goes in', async () => {
    const o = open('The lamp.\n', 'The lamp. It\n', 12);
    const base = o.view as unknown as { lastSavedData: string };
    base.lastSavedData = 'The lamp.\n';
    await o.v.app.vault.process(o.file, () => 'The lamp.\n\nPhone.\n');
    let told = 0;
    // As Obsidian merges: the two sides against what was saved last.
    o.v.app.vault.trigger = (name: string) => {
      if (name !== 'modify') return;
      told++;
      o.state.text = 'The lamp. It\n\nPhone.\n';
      base.lastSavedData = 'The lamp.\n\nPhone.\n';
    };
    const save = o.view.save.bind(o.view);
    o.view.save = async () => { base.lastSavedData = o.state.text; await save(); };
    expect(await writeNote(o.v.app, o.file, link)).toBe(true);
    expect(told).toBe(1);
    expect(o.v.text(A)).toEndWith('The lamp. It\n\nPhone.\n');
  });
  test('a pane that still holds the note from before is not believed', async () => {
    const o = open('The lamp.\n', 'Another note.\n', 0);
    Object.assign(o.view, { lastSavedData: 'Another note.\n' });
    expect(await textNow(o.v.app, o.file)).toBe('The lamp.\n');
    Object.assign(o.view, { lastSavedData: 'The lamp.\n' });
    expect(await textNow(o.v.app, o.file)).toBe('Another note.\n');
  });
  test('an editor that is still behind is not saved', async () => {
    const o = open('The lamp.\n', 'The lamp. It\n', 12);
    Object.assign(o.view, { lastSavedData: 'Older.\n' });
    o.v.app.vault.trigger = () => {};
    expect(await saveEditors(o.v.app, o.file)).toBe(false);
    expect(o.state.saves).toBe(0);
    expect(o.v.text(A)).toBe('The lamp.\n');
  });
});

describe('the question that opens a daily note, while somebody is at the note', () => {
  const Q = '\n## Asked\n\n> [!ask] one?\n> from [[Bank/lab#^b1]]\n\n';
  const first = (o: ReturnType<typeof open>, isWrittenIn = (): boolean => false) => insertFirstAsk(o.v.app, o.file, 'one?', { path: 'Bank/lab', blockId: 'b1' }, {}, isWrittenIn);
  const at = (o: ReturnType<typeof open>, line: number): void => { Object.assign(o.view.editor, { getCursor: () => ({ line, ch: 0 }) }); };
  test('the empty line with the cursor stays an empty line, and what is typed next stands on it', async () => {
    for (const text of ['Weather:\n\n## Notes\n\n', '']) {
      const o = open(text);
      at(o, text.split('\n').length - 1);
      expect(await first(o)).toBe(true);
      o.type('Cold.');
      expect(o.state.text).toBe(`${text}Cold.\n${Q}`);
    }
  });
  test('in the middle of the note it is the same', async () => {
    const o = open('## Asked\n\n\n\n## Closing\n', undefined, 10);
    at(o, 2);
    expect(await first(o)).toBe(true);
    o.type('Cold.');
    expect(o.state.text).toBe('## Asked\n\nCold.\n\n> [!ask] one?\n> from [[Bank/lab#^b1]]\n\n\n## Closing\n');
  });
  test('it goes in by the editor: words that are not saved yet stay whole', async () => {
    const o = open('Weather:\n', 'Weather:\nthe morn', 17);
    at(o, 1);
    expect(await first(o)).toBe(true);
    o.type('ing');
    expect(o.state.text).toBe(`Weather:\nthe morning\n${Q}`);
  });
  test('it does not come when somebody has begun to write, also in the last moment', async () => {
    const o = open('Weather:\n', 'Weather:\nthe morn', 17);
    at(o, 1);
    let asked = 0;
    expect(await first(o, () => ++asked > 0)).toBe(false);
    expect(asked).toBeGreaterThan(0);
    expect(o.state.text).toBe('Weather:\nthe morn');
  });
});
