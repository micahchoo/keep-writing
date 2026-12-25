// Obsidian is killed in the middle of a graduation. The words stand twice, or once; at the next start it is finished.

import { describe, expect, test } from 'bun:test';
import { graduate } from '../src/graduation';
import type { PieceChoice } from '../src/graduation';
import { StoppedGraduation } from '../src/stopped-graduation';
import { threadsOf } from '../src/threads';
import { fakeVault, mulberry32 } from './fake-vault';
import type { FakeVault } from './fake-vault';

const DAY = 'Sittings/2026-09-15.md';
const PIECE = 'Pieces/The river.md';
const FILE = 'plugin/graduating.json';
const NOTES = {
  [DAY]: 'Woke early.\n\n## Asked\n\n> [!ask] why the river?\n> from [[Bank/q#^b1]]\n\nBecause it keeps moving. ^a1\n\n> [!ask] who phoned?\n> from [[Bank/q#^b2]]\n\nMy aunt.\n',
  'Bank/q.md': '---\nkind: bank\n---\n- why the river? ^b1\n- who phoned? ^b2\n',
  'Notes/later.md': 'See [[2026-09-15#^a1]].\n',
};
class Killed extends Error {}

const choose = (v: FakeVault): PieceChoice[] => threadsOf(v.text(DAY), () => false).slice(0, 1).map((thread) => ({ thread, title: 'The river', folder: 'Pieces' }));
const stopped = (v: FakeVault) => new StoppedGraduation(v.app, FILE);

/** Press graduate, and have Obsidian die at write number `at`. Nothing after it runs, the clearing up neither. */
async function killedAt(v: FakeVault, at: number): Promise<void> {
  const { vault } = v.app;
  let n = 0;
  const real = { create: vault.create.bind(vault), process: vault.process.bind(vault), remove: vault.adapter.remove.bind(vault.adapter) };
  let dead = false;
  const write = <A extends unknown[], T>(job: (...a: A) => Promise<T>) => (...a: A): Promise<T> => {
    if (dead || n++ === at) { dead = true; return Promise.reject(new Killed()); }
    return job(...a);
  };
  Object.assign(vault, { create: write(real.create), process: write(real.process) });
  vault.adapter.remove = async (path) => { if (!dead) await real.remove(path); };
  const text = v.text(DAY);
  const choices = choose(v);
  await stopped(v).during(v.file(DAY), text, choices, () => graduate(v.app, v.file(DAY), text, choices)).catch(() => {});
  Object.assign(vault, { create: real.create, process: real.process });
  vault.adapter.remove = real.remove;
}

const wanted = async () => {
  const v = fakeVault(NOTES);
  await graduate(v.app, v.file(DAY), v.text(DAY), choose(v));
  return v.notes();
};

describe('at the next start', () => {
  test('the copy is there and the daily note has all words: it is finished as it would have been', async () => {
    const v = fakeVault(NOTES);
    await killedAt(v, 1);
    expect(v.text(PIECE)).toContain('Because it keeps moving.');
    expect(v.text(DAY)).toContain('Because it keeps moving.');
    expect(await stopped(v).goOn()).toBe('Obsidian was closed in the middle of a graduation. It is finished now: the words from 2026-09-15 are in “The river”.');
    expect(v.notes()).toEqual(await wanted());
  });

  test('nothing was made yet: nothing is done, and nothing is said', async () => {
    const v = fakeVault(NOTES);
    await killedAt(v, 0);
    expect(await stopped(v).goOn()).toBeNull();
    expect(v.notes()).toEqual(NOTES);
  });

  test('the copy was made and is still empty', async () => {
    const v = fakeVault(NOTES);
    await killedAt(v, 0);
    await v.app.vault.create(PIECE, '');
    await stopped(v).goOn();
    expect(v.notes()).toEqual(await wanted());
  });

  test('the words had left the daily note: that is all there was to do there', async () => {
    const v = fakeVault(NOTES);
    await killedAt(v, 2);
    expect(v.text('Notes/later.md')).toBe(NOTES['Notes/later.md']);
    expect(await stopped(v).goOn()).toBe('Obsidian was closed in the middle of a graduation. It is finished now: the links to the words from 2026-09-15 lead to “The river”.');
    expect(v.notes()).toEqual(await wanted());
    expect(await stopped(v).goOn()).toBeNull();
  });

  test('the links are found in the words of the notes: Obsidian’s index can be older than an edit', async () => {
    const v = fakeVault(NOTES);
    await killedAt(v, 2);
    const real = v.app.metadataCache.getFileCache.bind(v.app.metadataCache);
    v.app.metadataCache.getFileCache = (file) => (file.path === 'Notes/later.md' ? {} : real(file));
    await stopped(v).goOn();
    expect(v.text('Notes/later.md')).toBe('See [[Pieces/The river#^a1]].\n');
  });

  test('a link that cannot be saved is said, and tried again at the next start', async () => {
    const v = fakeVault(NOTES);
    await killedAt(v, 2);
    const real = v.app.vault.process.bind(v.app.vault);
    v.app.vault.process = (file, change) => (file.path === 'Notes/later.md' ? Promise.reject(new Error('locked')) : real(file, change));
    expect(await stopped(v).goOn()).toContain('Links in “later” could not be saved');
    v.app.vault.process = real;
    expect(await stopped(v).goOn()).toContain('It is finished now');
    expect(v.notes()).toEqual(await wanted());
  });

  test('the words are not in the piece any more: the link stays, and it is said once', async () => {
    const v = fakeVault(NOTES);
    await killedAt(v, 2);
    await v.app.vault.process(v.file(PIECE), (t) => t.replace(' ^a1', ''));
    expect(await stopped(v).goOn()).toContain('Links in “later”');
    expect(v.text('Notes/later.md')).toBe(NOTES['Notes/later.md']);
    expect(await stopped(v).goOn()).toBeNull();
  });

  test('another graduation before the first one is finished: neither is forgotten', async () => {
    const v = fakeVault(NOTES);
    await killedAt(v, 2);
    const text = v.text(DAY);
    const choices = threadsOf(text, () => false).slice(0, 1).map((thread) => ({ thread, title: 'My aunt', folder: 'Pieces' }));
    await stopped(v).during(v.file(DAY), text, choices, () => graduate(v.app, v.file(DAY), text, choices));
    await stopped(v).goOn();
    expect(v.text('Notes/later.md')).toBe('See [[Pieces/The river#^a1]].\n');
    expect(v.notes()[FILE]).toBeUndefined();
  });

  test('whatever its owner wrote since: only links to the words that moved are changed', async () => {
    const random = mulberry32(17);
    const pick = <T>(all: T[]): T => all[Math.floor(random() * all.length)] as T;
    const lines = ['See [[2026-09-15#^a1]] again.', 'Now [[2026-09-15|the day]].', 'The [[2026-09-15#^zz9]] one.', '![[Sittings/2026-09-15#^a1|old]]', '[[other#^a1]] is not it.', 'Plain ^a1 words.', '[words](2026-09-15.md#^a1)', '[[Pieces/The river#^a1]]', '`[[2026-09-15#^a1]]`', ''];
    const first = fakeVault({ ...NOTES, 'Notes/other.md': 'Mine. ^a1\n', 'Notes/third.md': 'x\n' });
    await killedAt(first, 2);
    const left = first.notes();
    for (let round = 0; round < 60; round++) {
      const v = fakeVault(left);
      for (let n = 0; n < 5; n++) {
        const line = pick(lines);
        await v.app.vault.process(v.file(pick(['Notes/later.md', 'Notes/other.md', 'Notes/third.md'])), (t) => pick([`${t}${line}\n`, `${line}\n${t}`, `${line}\n`]));
      }
      const back = random() < 0.2;
      if (back) await v.app.vault.process(v.file(DAY), (t) => `${t}\nWords of today. ^a1\n`);
      const { [FILE]: _file, ...before } = v.notes();
      await stopped(v).goOn();
      // Code is no link; a link in it stays.
      const moved = (t: string): string => (back ? t : t.replace(/(^|[^`])\[\[(?:Sittings\/)?2026-09-15#\^a1/gm, '$1[[Pieces/The river#^a1'));
      expect(v.notes()).toEqual(Object.fromEntries(Object.entries(before).map(([path, t]) => [path, path.startsWith('Notes/') ? moved(t) : t])));
    }
  });

  test('the daily note has another name since: nothing is changed, and it is said', async () => {
    const v = fakeVault(NOTES);
    await killedAt(v, 1);
    await v.app.fileManager.renameFile(v.file(DAY), 'Sittings/2026-09-15 river.md');
    expect(await stopped(v).goOn()).toBe('Obsidian was closed in the middle of a graduation, and it could not be finished, because “2026-09-15” is deleted or has another name. Its words can stand in “The river” too. If they stand twice, delete one of the two.');
    expect(v.text(PIECE)).toContain('Because it keeps moving.');
  });

  test.each([
    ['the copy was written in', PIECE, (t: string) => `${t}\nMore.\n`],
    ['the answer was changed', DAY, (t: string) => t.replace('keeps moving', 'never stops')],
    ['the question is gone', DAY, (t: string) => t.replace('why the river?', 'why a river?')],
  ])('since then %s: nothing is changed, and it is said', async (_, path, change) => {
    const v = fakeVault(NOTES);
    await killedAt(v, 1);
    await v.app.vault.process(v.file(path), change);
    const { [FILE]: _file, ...before } = v.notes();
    expect(await stopped(v).goOn()).toBe('Obsidian was closed in the middle of a graduation, and it could not be finished, because a note was changed since. Compare “2026-09-15” with “The river”, and delete what stands twice.');
    expect(v.notes()).toEqual(before);
    expect(await stopped(v).goOn()).toBeNull();
  });

  test.each(['{"daily":', JSON.stringify({ daily: DAY, pieces: [{ question: 'why the river?', sourceRef: 'Bank/q#^b1', nth: 0, title: 'The river', folder: 'Pieces', path: PIECE, headings: [5] }] })])('a file that is no such thing is cleared away', async (text) => {
    const v = fakeVault({ ...NOTES, [FILE]: text });
    expect(await stopped(v).goOn()).toBeNull();
    expect(v.notes()).toEqual(NOTES);
  });

  test('Obsidian has not read every note yet: it waits, for a link in one would be missed', async () => {
    const v = fakeVault(NOTES);
    await killedAt(v, 1);
    const { metadataCache } = v.app;
    const real = metadataCache.getFileCache.bind(metadataCache);
    let looks = 0;
    metadataCache.getFileCache = (file) => (file.path === 'Notes/later.md' && looks++ < 2 ? null : real(file));
    await stopped(v).goOn();
    expect(v.text('Notes/later.md')).toBe('See [[Pieces/The river#^a1]].\n');
  });
});

test('a graduation that ends, well or not, leaves no file', async () => {
  const v = fakeVault(NOTES);
  const text = v.text(DAY);
  await stopped(v).during(v.file(DAY), text, choose(v), () => graduate(v.app, v.file(DAY), text, choose(v)));
  expect(v.notes()[FILE]).toBeUndefined();
  await stopped(v).during(v.file(DAY), text, choose(v), () => Promise.reject(new Error('no'))).catch(() => {});
  expect(v.notes()[FILE]).toBeUndefined();
});
