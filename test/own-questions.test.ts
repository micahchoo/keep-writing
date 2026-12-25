// Questions from old daily notes: which notes are read, what is offered, and what becomes of a chosen one.

import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test';
import { loadBank, originLine, parseBankLine } from '../src/bank';
import { Interview } from '../src/interview';
import type { InterviewSurface } from '../src/interview';
import { OwnQuestions } from '../src/own-questions';
import type { FoundQuestion } from '../src/own-questions';
import { DEFAULT_SETTINGS } from '../src/settings';
import { fakeVault, mulberry32 } from './fake-vault';
import type { FakeVault } from './fake-vault';

const TODAY = 'Sittings/2026-12-25.md';
const OLD = 'Sittings/2024-03-01.md';
const BANK = '---\nkind: bank\n---\n\n- which chair is nearest? ^b1\n';
const WHY = 'Why did I stop drawing?';
const PARAGRAPH = `I walked home along the wall. ${WHY} I had the pencils out.`;
const CUSTOM = 'Bank/Custom.md';

beforeEach(() => { setSystemTime(new Date(2026, 11, 25, 12)); });
afterEach(() => { setSystemTime(); });

function setUp(notes: Record<string, string>, settings = {}) {
  const v = fakeVault({ 'Bank/lab.md': BANK, [TODAY]: '## Asked\n', ...notes });
  const said: string[] = [];
  const surface: InterviewSurface = { placeCursor: () => true, notice: (m) => { said.push(m); }, settle: async () => {}, leave: async () => {} };
  const all = { ...DEFAULT_SETTINGS, bankWeights: {}, ...settings };
  const i = new Interview({ app: v.app, settings: all, model: { available: false } } as never, surface);
  return { v, i, said, settings: all };
}

/** Everything that is offered, in order. */
async function offered({ v, i }: { v: FakeVault; i: Interview }, count = Infinity, seed = 1): Promise<FoundQuestion[]> {
  let done = (): void => {};
  const found = new Promise<void>((resolve) => { done = resolve; });
  const all = new OwnQuestions(v.app, () => i.ownQuestionRules(), () => { if (all.isSettled) done(); }, mulberry32(seed));
  all.want(count);
  await found;
  return [...all.rows];
}
const words = async (...a: Parameters<typeof offered>): Promise<string[]> => (await offered(...a)).map((q) => q.question);

describe('which notes', () => {
  test('daily notes of the days before today', async () => {
    const s = setUp({ [OLD]: PARAGRAPH, [TODAY]: 'Why am I here today?\n', 'Pieces/river.md': 'Why did I leave the river?\n', 'Bank/x.md': 'Why do I write a bank?\n' });
    expect(await offered(s)).toMatchObject([{ question: WHY, file: { path: OLD }, about: 'I walked home along the wall. … I had the pencils out.' }]);
  });
  test.each([
    ['a template', 'Sittings/Templates/day.md', PARAGRAPH],
    ['a copy that a sync made', 'Sittings/2024-03-01 (conflict 2026-12-23).md', PARAGRAPH],
    ['a page that was clipped from the web', OLD, `---\nsource: https://x.example/a\n---\n${PARAGRAPH}`],
    ['a page of the site', OLD, `---\nstatus: page\n---\n${PARAGRAPH}`],
  ])('not %s', async (_, path, text) => { expect(await words(setUp({ [path]: text }))).toEqual([]); });
  test('not one that Obsidian leaves out of its search', async () => {
    const s = setUp({ [OLD]: PARAGRAPH });
    Object.assign(s.v.app.metadataCache, { isUserIgnored: (path: string) => path === OLD });
    expect(await words(s)).toEqual([]);
  });
  test('three are found without reading every note, and the notes keep their bytes', async () => {
    const notes = Object.fromEntries(Array.from({ length: 400 }, (_, n) => [`Sittings/${2000 + Math.floor(n / 28)}-01-${String(1 + (n % 28)).padStart(2, '0')}.md`, `Why did I keep the letter number ${n}?\n`]));
    const s = setUp(notes);
    const { vault } = s.v.app;
    const read = vault.cachedRead.bind(vault);
    let reads = 0;
    vault.cachedRead = (f) => { reads++; return read(f); };
    expect((await offered(s, 4)).length).toBe(4);
    expect(reads).toBeLessThan(12);
    expect(s.v.writes).toEqual([]);
  });
});

describe('Obsidian still reads the notes', () => {
  const NOTES = { [OLD]: PARAGRAPH, 'Sittings/2024-03-02.md': 'Why am I afraid of the lake?\n', 'Sittings/2024-03-03.md': `---\nstatus: page\n---\nWhy do I write pages?\n` };
  test('all are looked for until it has read them; until then the list does not say that it has all', async () => {
    const s = setUp(NOTES);
    const { metadataCache } = s.v.app;
    const real = metadataCache.getFileCache.bind(metadataCache);
    let hasRead = false;
    metadataCache.getFileCache = (f) => (!hasRead && f.path.startsWith('Sittings/') && f.path !== OLD ? null : real(f));
    const all = new OwnQuestions(s.v.app, () => s.i.ownQuestionRules(), () => {}, mulberry32(1));
    all.want(Infinity);
    await new Promise((resolve) => { setTimeout(resolve, 30); });
    expect([all.rows.map((r) => r.question), all.isAll, all.isSettled]).toEqual([[WHY], false, false]);
    hasRead = true;
    while (!all.isSettled) await new Promise((resolve) => { setTimeout(resolve, 5); });
    expect([all.rows.map((r) => r.question), all.isAll]).toEqual([[WHY, 'Why am I afraid of the lake?'], true]);
  });
  test('it reads a note anew in the moment that the list reads it: the note is looked at again', async () => {
    const s = setUp({ [OLD]: PARAGRAPH });
    const { metadataCache, vault } = s.v.app;
    const cache = metadataCache.getFileCache.bind(metadataCache);
    const read = vault.cachedRead.bind(vault);
    let isGone = false;
    metadataCache.getFileCache = (f) => (isGone && f.path === OLD ? null : cache(f));
    vault.cachedRead = async (f) => {
      if (f.path === OLD) {
        isGone = true;
        setTimeout(() => { isGone = false; vault.cachedRead = read; }, 20);
      }
      return read(f);
    };
    expect(await words(s)).toEqual([WHY]);
  });
  test('the first ones do not wait for the others', async () => {
    const s = setUp(NOTES);
    const { metadataCache } = s.v.app;
    const real = metadataCache.getFileCache.bind(metadataCache);
    metadataCache.getFileCache = (f) => (f.path.startsWith('Sittings/') && f.path !== OLD ? null : real(f));
    expect(await words(s, 1)).toEqual([WHY]);
  });
});

describe('where in a note', () => {
  test.each([
    ['an item of a list', '- Slept.\n- Why do I feel guilty when I rest?\n', ['Why do I feel guilty when I rest?']],
    ['a task', '- [ ] Why do I feel guilty when I rest?\n', []],
    ['a heading', '## Why do I feel guilty when I rest?\n', []],
    ['a quote', '> Why do I feel guilty when I rest?\n', []],
    ['a question of the plugin', '> [!ask] Why do I feel guilty when I rest?\n> from [[Bank/lab#^b1]]\n', []],
    ['an answer to one', '> [!ask] which chair is nearest?\n> from [[Bank/lab#^b1]]\n\nThe green one. Why do I never sit in it?\n', ['Why do I never sit in it?']],
    ['a block of code', '```\nWhy do I feel guilty when I rest?\n```\n', []],
    ['answered in the next paragraph', 'Why do I feel guilty when I rest?\n\nBecause nobody taught me to.\n', []],
    ['with a paragraph below that is no answer', 'Why do I feel guilty when I rest?\n\nIt rained until noon.\n', ['Why do I feel guilty when I rest?']],
    ['answered in the next item', '- Why do I feel guilty when I rest?\n- Because nobody taught me to.\n', []],
    ['in a letter', 'Dear Anna,\n\nWhy do I never write to you?\n\nWhat keeps me from it?\n', []],
  ])('%s', async (_, text, own) => { expect(await words(setUp({ [OLD]: text }))).toEqual(own); });
});

describe('not twice, and in what order', () => {
  test('one that a bank has, in other signs and letters', async () => {
    expect(await words(setUp({ [OLD]: 'So: Which chair is nearest ?!\n' }))).toEqual([]);
  });
  test('one that stands in the template of the day', async () => {
    const s = setUp({ [OLD]: 'What am I grateful for?\n', 'Extra/day.md': 'What am I grateful for?\n' });
    Object.assign(s.v.app, { internalPlugins: { getPluginById: (id: string) => (id === 'daily-notes' ? { enabled: true, instance: { options: { folder: 'Sittings', template: 'Extra/day' } } } : null) } });
    expect(await words(s)).toEqual([]);
  });
  test('in two notes: once', async () => {
    expect(await words(setUp({ [OLD]: PARAGRAPH, 'Sittings/2024-03-02.md': 'why did i stop drawing??' }))).toHaveLength(1);
  });
  test('one of each note first, then the others; what does not speak of oneself comes last', async () => {
    const s = setUp({ [OLD]: 'Why do I hide? What do I fear?\n', 'Sittings/2024-03-02.md': 'Do we have any eggs?\n', 'Sittings/2024-03-03.md': 'What would I keep?\n' });
    for (let seed = 1; seed < 9; seed++) {
      const all = await offered(s, Infinity, seed);
      expect(new Set(all.slice(0, 2).map((q) => q.file.path)).size).toBe(2);
      expect(all.map((q) => q.question).slice(3)).toEqual(['Do we have any eggs?']);
    }
  });
});

describe('a chosen one', () => {
  const one = async (s: ReturnType<typeof setUp>) => (await offered(s))[0] as FoundQuestion;
  const LINE = /^- Why did I stop drawing\? \(from \[\[Sittings\/2024-03-01\]\]\) \^kw-[a-z0-9]{7}$/m;

  test('is kept for a draw, with a link to where it stands', async () => {
    const s = setUp({ [OLD]: PARAGRAPH });
    expect(await s.i.keepQuestion(await one(s))).toEqual({ paused: false });
    expect(s.v.text(CUSTOM)).toMatch(LINE);
    const [q] = await loadBank(s.v.app, s.v.file(CUSTOM), 'Bank');
    expect(q).toMatchObject({ text: WHY, origin: 'Sittings/2024-03-01' });
    expect(s.v.text(OLD)).toBe(PARAGRAPH);
    expect(await words(s)).toEqual([]);
  });

  test('taken back, the bank is as it was, and it is offered again', async () => {
    const s = setUp({ [OLD]: PARAGRAPH, [CUSTOM]: '---\nkind: bank\n---\n- mine?\n' });
    const q = await one(s);
    await s.i.keepQuestion(q);
    await s.v.app.fileManager.renameFile(s.v.file(OLD), 'Sittings/2024-03-01 lake.md');
    await s.i.unkeepQuestion(q);
    expect(s.v.text(CUSTOM)).toBe('---\nkind: bank\n---\n- mine?\n');
    expect(await words(s)).toEqual([WHY]);
  });

  test('its line was changed in the bank: that is somebody’s words, and stays', async () => {
    const s = setUp({ [OLD]: PARAGRAPH });
    const q = await one(s);
    await s.i.keepQuestion(q);
    await s.v.app.vault.process(s.v.file(CUSTOM), (t) => t.replace('stop drawing', 'ever stop drawing'));
    const now = s.v.text(CUSTOM);
    await expect(s.i.unkeepQuestion(q)).rejects.toThrow('was changed');
    expect(s.v.text(CUSTOM)).toBe(now);
  });

  test('is asked in today’s note, with the words around it and the way back', async () => {
    const s = setUp({ [OLD]: PARAGRAPH });
    await s.i.askQuestion(s.v.file(TODAY), await one(s));
    expect(s.v.text(TODAY)).toMatch(/^## Asked\n\n> \[!ask\] Why did I stop drawing\?\n> from \[\[Bank\/Custom#\^kw-[a-z0-9]{7}\]\]\n> > I walked home along the wall\. Why did I stop drawing\? I had the pencils out\.\n> > — \[\[Sittings\/2024-03-01\|2024-03-01\]\]\n\n$/);
    expect(s.v.text(OLD)).toBe(PARAGRAPH);
  });

  test('alone in its paragraph, it is not said twice', async () => {
    const s = setUp({ [OLD]: `${WHY} ^abc123\n` });
    await s.i.askQuestion(s.v.file(TODAY), await one(s));
    expect(s.v.text(TODAY)).toContain('\n> > — [[Sittings/2024-03-01|2024-03-01]]\n');
    expect(s.v.text(TODAY).split(WHY).length).toBe(2);
  });

  test('drawn weeks later, it brings the same; and from the note as it is called then', async () => {
    const s = setUp({ [OLD]: PARAGRAPH });
    await s.i.keepQuestion(await one(s));
    await s.v.app.fileManager.renameFile(s.v.file(OLD), 'Sittings/2024-03-01 the wall.md');
    const [kept] = await loadBank(s.v.app, s.v.file(CUSTOM), 'Bank');
    await s.i.accept(s.v.file(TODAY), { source: kept } as never);
    expect(s.v.text(TODAY)).toContain('> > I walked home along the wall.');
    expect(s.v.text(TODAY)).toContain('> > — [[Sittings/2024-03-01 the wall|2024-03-01 the wall]]');
  });

  test('it opens a new day', async () => {
    const s = setUp({ [OLD]: PARAGRAPH, 'Bank/lab.md': '---\nkind: bank\n---\n' });
    await s.i.keepQuestion(await one(s));
    expect(await s.i.seed(s.v.file(TODAY))).toBe(true);
    expect(s.v.text(TODAY)).toContain(`> [!ask] ${WHY}`);
    expect(s.v.text(TODAY)).toContain('> > — [[Sittings/2024-03-01|2024-03-01]]');
  });

  test('the old note is gone, or has other words by then: it is asked all the same', async () => {
    const s = setUp({ [OLD]: PARAGRAPH });
    await s.i.keepQuestion(await one(s));
    const [kept] = await loadBank(s.v.app, s.v.file(CUSTOM), 'Bank');
    await s.v.app.vault.process(s.v.file(OLD), () => 'Nothing of that.\n');
    await s.i.accept(s.v.file(TODAY), { source: kept } as never);
    expect(s.v.text(TODAY)).not.toContain('Nothing of that');
    expect(s.v.text(TODAY)).toContain('> > — [[Sittings/2024-03-01|2024-03-01]]');
    await s.v.app.fileManager.trashFile(s.v.file(OLD));
    await s.v.app.vault.process(s.v.file(TODAY), () => '## Asked\n');
    await s.i.accept(s.v.file(TODAY), { source: kept } as never);
    expect(s.v.text(TODAY)).toMatch(/> from \[\[Bank\/Custom#\^kw-[a-z0-9]{7}\]\]\n\n$/);
  });

  test('changed or deleted between the list and the press: it says so, and writes nothing', async () => {
    const s = setUp({ [OLD]: PARAGRAPH });
    const q = await one(s);
    expect(await s.i.refusesQuestion(q)).toBeNull();
    await s.v.app.vault.process(s.v.file(OLD), (t) => t.replace('drawing', 'painting'));
    expect(await s.i.refusesQuestion(q)).toBe('This question is not in 2024-03-01 any more. Nothing was changed.');
    await expect(s.i.keepQuestion(q)).rejects.toThrow('not in 2024-03-01 any more');
    await s.v.app.fileManager.trashFile(s.v.file(OLD));
    await expect(s.i.keepQuestion(q)).rejects.toThrow('not in 2024-03-01 any more');
    expect(s.v.file(CUSTOM)).toBeUndefined();
  });

  test('pressed twice, it stands once', async () => {
    const s = setUp({ [OLD]: PARAGRAPH });
    const q = await one(s);
    await Promise.all([s.i.keepQuestion(q), s.i.keepQuestion(q)]);
    await s.i.askQuestion(s.v.file(TODAY), q);
    expect(s.v.text(CUSTOM).split(WHY).length).toBe(2);
  });

  test('typed into the bank by hand while the list was open, with a tag: there is no second line', async () => {
    const mine = `---\nkind: bank\n---\n\n- ${WHY} #register/art\n`;
    const s = setUp({ [OLD]: PARAGRAPH, [CUSTOM]: '---\nkind: bank\n---\n' });
    const q = await one(s);
    await s.v.app.vault.process(s.v.file(CUSTOM), () => mine);
    await s.i.keepQuestion(q);
    expect(s.v.text(CUSTOM)).toBe(mine);
  });

  /** Obsidian's index has not come to these notes yet. */
  const lagging = (s: ReturnType<typeof setUp>, isBehind: (path: string) => boolean): void => {
    const { metadataCache } = s.v.app;
    const real = metadataCache.getFileCache.bind(metadataCache);
    metadataCache.getFileCache = (f) => (isBehind(f.path) ? null : real(f));
  };
  test('the bank was made a moment ago, and Obsidian has not read it yet: it is a bank', async () => {
    const s = setUp({ [OLD]: `${PARAGRAPH}\n\nWhy am I afraid of the lake?\n` });
    const [a, b] = await offered(s) as [FoundQuestion, FoundQuestion];
    lagging(s, (path) => path === CUSTOM);
    await s.i.keepQuestion(a);
    await s.i.keepQuestion(b);
    await s.i.askOwn(s.v.file(TODAY), a.question);
    expect(s.v.text(CUSTOM).match(/^- .*$/gm)?.length).toBe(2);
    expect(await words(s)).toEqual([]);
  });
  test.each([
    ['code', '```\nx\n'], ['a comment', '%%\nnot now\n'],
  ])('the bank ends in %s that is not ended: no draw would find a line there, so it says so', async (_, end) => {
    const bank = `---\nkind: bank\n---\n\n${end}`;
    const s = setUp({ [OLD]: PARAGRAPH, [CUSTOM]: bank });
    await expect(s.i.keepQuestion(await one(s))).rejects.toThrow('no draw would find the question there');
    expect(s.v.text(CUSTOM)).toBe(bank);
  });
  test('the bank ends in HTML: the line stands below it', async () => {
    const s = setUp({ [OLD]: PARAGRAPH, [CUSTOM]: '---\nkind: bank\n---\n\n<div>x</div>\n' });
    await s.i.keepQuestion(await one(s));
    expect(s.v.text(CUSTOM)).toContain('<div>x</div>\n\n- Why did I');
  });
  test('the name of the old note cannot stand in a link: no dead link is written', async () => {
    const s = setUp({ 'Sittings/2024-03-01 | lake.md': PARAGRAPH });
    const q = await one(s);
    await s.i.askQuestion(s.v.file(TODAY), q);
    expect(s.v.text(CUSTOM)).toMatch(/^- Why did I stop drawing\? \^kw-[a-z0-9]{7}$/m);
    expect(s.v.text(TODAY)).toContain('> > — 2024-03-01 | lake\n');
    await s.i.unkeepQuestion(q);
    expect(s.v.text(CUSTOM)).not.toContain(WHY);
  });

  test('the bank of own questions is paused, or is no bank', async () => {
    const paused = setUp({ [OLD]: PARAGRAPH }, { bankWeights: { 'Custom.md': 0 } });
    expect(await paused.i.keepQuestion(await one(paused))).toEqual({ paused: true });
    const other = setUp({ [OLD]: PARAGRAPH, [CUSTOM]: 'A note of mine.\n' });
    await expect(other.i.keepQuestion(await one(other))).rejects.toThrow('Bank/Custom.md is not a question bank');
    expect(other.v.text(CUSTOM)).toBe('A note of mine.\n');
  });
});

describe('one that is not wanted', () => {
  test('is not offered again, whatever its signs; its words are written nowhere', async () => {
    const s = setUp({ [OLD]: PARAGRAPH });
    const [q] = await offered(s);
    s.settings.refusedQuestions = [(q as FoundQuestion).id];
    expect(JSON.stringify(s.settings.refusedQuestions)).not.toContain('draw');
    await s.v.app.vault.process(s.v.file(OLD), (t) => t.replace('drawing?', 'drawing?!'));
    expect(await words(s)).toEqual([]);
  });
});

test('a line of a bank with its place reads as the question alone, wherever a tag stands', () => {
  expect(parseBankLine('- Why did I stop? (from [[Sittings/a #1|x]]) #register/fact ^kw-1')).toEqual({ text: 'Why did I stop?', register: 'fact', role: null, origin: 'Sittings/a #1' });
  expect(parseBankLine('- Why did I stop (from the wall)? ^kw-1')).toEqual({ text: 'Why did I stop (from the wall)?', register: 'none', role: null });
});

test.each(['Sittings/2024-03-03 [x] c', 'Sittings/2024-03-04 a]', 'Sittings/2024-03-02 #tag ^b'])('the line of a question from “%s” is read back as the question and its place', (path) => {
  expect(parseBankLine(originLine(WHY, path))).toMatchObject({ text: WHY, origin: path });
});
