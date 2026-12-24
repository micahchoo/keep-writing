import { afterAll, beforeAll, expect, test } from 'bun:test';
import { appendAsk, asksIn, keptId, markAnswered } from '../src/asks';
import { graduate } from '../src/graduation';
import { graduatesOf, planTakeBack, takeBack } from '../src/take-back';
import { threadsOf } from '../src/threads';
import { fakeVault } from './fake-vault';
import type { FakeVault } from './fake-vault';

// What the way back may take: a note goes to the trash, and words leave a note,
// only when a record names it and the words are known to be those that left.

const { setTimeout: later } = globalThis;
beforeAll(() => { globalThis.setTimeout = ((job: () => void) => later(job, 0)) as unknown as typeof setTimeout; });
afterAll(() => { globalThis.setTimeout = later; });

const DAY = 'Sittings/2026-05-04.md';
const P = 'Pieces/The river.md';
const ask = (q: string, from: string, answer: string) => `> [!ask] ${q}\n> from [[${from}]]\n\n${answer}\n\n`;
const BODY = `The morning was wet.\n\n## Asked\n\n${ask('which chair is nearest?', 'Bank/q#^k1', 'The green chair by the stove. ^aaa111\n\nIt has one short leg.')}${ask('why the stove?', 'Sittings/2026-05-04#^aaa111', 'Because the kitchen is warm. ^bbb222')}${ask('who phoned last?', 'Bank/q#^k2', 'My sister, about the river. ^ccc333')}## Closing\n\nGood night.\n`;
const TEXT = `---\nanswers:\n  - "[[Bank/q#^k1]]"\n  - "[[Bank/q#^k2]]"\n---\n${BODY}`;

const out = async (v: FakeVault, picks: [number, string][] = [[0, 'The river']], day = DAY) => {
  const threads = threadsOf(v.text(day), (path) => v.app.metadataCache.getFirstLinkpathDest(path, day)?.path === day);
  return graduate(v.app, v.file(day), v.text(day), picks.map(([t, title]) => ({ thread: threads[t]!, title, folder: 'Pieces' })));
};
const back = async (v: FakeVault, from: string, nth = 0) => {
  const plan = await planTakeBack(v.app, (await graduatesOf(v.app, v.file(from)))[nth]!);
  return { more: plan.more.join('\n'), ...(await takeBack(v.app, plan)) };
};
/** A daily note without the ids that graduation gave to answers that had none. */
const noNewIds = (text: string) => text.replace(/ \^[a-z0-9]{6}$/gm, '');
const refused = async (v: FakeVault, job: () => Promise<unknown>): Promise<string> => {
  const [before, trash] = [v.notes(), v.trash.length];
  const said = await job().then(() => { throw new Error('it was not refused'); }, (e: Error) => e.message);
  expect(v.notes()).toEqual(before);
  expect(v.trash).toHaveLength(trash);
  return said;
};
const edit = (v: FakeVault, path: string, change: (t: string) => string) => v.app.vault.process(v.file(path), change);
const count = (v: FakeVault, words: string) => Object.values(v.notes()).join('\n').split(words).length - 1;
const once = (v: FakeVault, ...all: string[]) => { for (const w of all) expect([w, count(v, w)]).toEqual([w, 1]); };

test.each([
  ['a conflict copy of the daily note', 'Sittings/2026-05-04 (conflicted copy).md', BODY, DAY],
  ['the copy itself', 'Sittings/2026-05-04 (conflicted copy).md', BODY, 'Sittings/2026-05-04 (conflicted copy).md'],
  ['a note of the same day with one line of it', 'Notes/Tea.md', '---\ndate: 2026-05-04\n---\nGood night.\n', 'Notes/Tea.md'],
  ['a quote with its id', 'Notes/Family.md', '# Family\n\n## Sister\n\nMy sister, about the river. ^ccc333\n', 'Notes/Family.md'],
  ['a copy with answers of its own', 'Notes/x.md', '---\ndate: 2026-05-04\nanswers:\n  - "[[Notes/own]]"\n---\n## who phoned last?\n\nMy sister, about the river. ^ccc333\n', 'Notes/x.md'],
])('no record: %s is never taken for a piece', async (_, path, text, from) => {
  for (const daily of [TEXT, BODY]) {
    const v = fakeVault({ [DAY]: daily, [path]: text });
    await refused(v, () => back(v, from));
  }
});

test('a backup of the day has the ids too: with the piece gone, it is not taken for the piece', async () => {
  const v = fakeVault({ [DAY]: TEXT });
  await out(v);
  await v.app.fileManager.trashFile(v.file(P));
  await v.app.vault.create('Notes/backup.md', TEXT);
  expect(await refused(v, () => back(v, DAY))).toContain('is not in the vault');
});

test('two daily notes with a record of the piece: it asks which is the copy, from every note', async () => {
  const v = fakeVault({ [DAY]: TEXT });
  await out(v);
  await v.app.vault.create('Sittings/2026-05-04 (conflict).md', v.text(DAY));
  for (const from of [P, DAY, 'Sittings/2026-05-04 (conflict).md']) expect(await refused(v, () => back(v, from))).toContain('both say that they graduated to “The river”');
});

/** What Obsidian's own "Merge entire file with" leaves: the words at the end, the links pointed at the new note, `title` and `date` of the merged one. */
const merge = async (v: FakeVault, from: string, to: string) => {
  const body = v.text(from).replace(/^---\n[\s\S]*?\n---\n/, '');
  await edit(v, to, (t) => `${t.trimEnd()}\n\n${body}`.replace(/^(---\n[\s\S]*?)(?:title: .*\n)?(?:date: .*\n)?([\s\S]*?---\n)/, (_, a: string, b: string) => `${a}title: "${from.slice(7, -3)}"\ndate: 2026-05-04\n${b}`));
  await v.app.fileManager.trashFile(v.file(from));
  v.trash.length = 0;
  await edit(v, DAY, (t) => t.replaceAll(from.slice(0, -3), to.slice(0, -3)));
};

test('two pieces merged into one: each thread comes back alone, and every word stands once', async () => {
  const [text, second] = [TEXT, 1];
  for (const order of [0, 1]) {
    const v = fakeVault({ [DAY]: text });
    await out(v, [[0, 'One'], [second, 'Two']]);
    await merge(v, 'Pieces/Two.md', 'Pieces/One.md');
    const words = ['The green chair', 'Because the kitchen', 'My sister, about', 'It has one short leg'];
    expect(await graduatesOf(v.app, v.file('Pieces/One.md'))).toHaveLength(2);
    const { more, said } = await back(v, 'Pieces/One.md', order);
    const [name, other] = order ? ['Two', 'One'] : ['One', 'Two'];
    expect(more).toContain(`“One” stays in the vault, with the words of “${other}” (which left 2026-05-04 too). Without`);
    expect(more).not.toContain('not under a question');
    expect(said).toContain(`“${name}” is back in 2026-05-04.`);
    once(v, ...words);
    expect(v.trash).toEqual([]);
    await back(v, DAY);
    once(v, ...words);
    expect(v.text(DAY)).toBe(text);
  }
});

test('a piece merged into an essay: only the words that left come back, and the list says what stays', async () => {
  const v = fakeVault({ [DAY]: TEXT, 'Pieces/Essay.md': '---\ntags: [long]\n---\nMy essay of ten years.\n\n## Chapter one\n\nIt rained in the valley.\n' });
  await out(v);
  await merge(v, P, 'Pieces/Essay.md');
  const { more } = await back(v, 'Pieces/Essay.md');
  expect(v.text(DAY)).toBe(TEXT);
  expect(v.text('Pieces/Essay.md')).toContain('---\nMy essay of ten years.\n\n## Chapter one\n\nIt rained in the valley.\n');
  expect(more).toContain('My essay of ten years.');
  expect(v.trash).toEqual([]);
});

test('its words pasted under a heading of an essay: it is not certain what belongs to them, so it refuses', async () => {
  const v = fakeVault({ [DAY]: TEXT });
  await out(v);
  await edit(v, P, () => '---\ntitle: "The river"\n---\n## Chapter one\n\nIt rained.\n\nThe green chair by the stove. ^aaa111\n\nThen it stopped.\n\n## why the stove?\n\nBecause the kitchen is warm. ^bbb222\n');
  expect(await refused(v, () => back(v, P))).toContain('“which chair is nearest?”');
});

test('the list says how much was written since, and shows it', async () => {
  const v = fakeVault({ [DAY]: TEXT });
  await out(v);
  await edit(v, P, (t) => t.replace('It has one short leg.', 'It has one short leg.\n\nWe bought it in June, from a man who sold clocks.\n\nHe wept.'));
  const { more } = await back(v, P);
  expect(more).toBe('2 paragraphs (13 words) in “The river” were written or changed since it graduated. They go back to 2026-05-04 too: “We bought it in June, from a man who…”');
});

test('links to the whole piece, or to a heading of it, stay as they are, and the list says so', async () => {
  const plan = 'I will write [[The river]] and ![[The river#why the stove?]] and [[The river#^bbb222]].\n';
  const v = fakeVault({ [DAY]: TEXT, 'Notes/plan.md': plan });
  await out(v);
  const { more } = await back(v, P);
  expect(v.text('Notes/plan.md')).toBe(plan.replace('[[The river#^bbb222]]', '[[Sittings/2026-05-04#^bbb222]]'));
  expect(more).toBe('2 links in “plan” name “The river” or a heading in it, not a paragraph that goes back. They are not changed, and will not find it.');
});

test.each(['title: "The river?"', 'return-to: ask Maya about the bridge', 'answers:\n  - "[[Bank/q#^k1]]"\n  - "[[Notes/own question]]"'])('what a person put in the properties stays in the piece: %s', async (property) => {
  const v = fakeVault({ [DAY]: TEXT });
  await out(v);
  await edit(v, P, (t) => t.replace(property.startsWith('title') ? /title:.*\n/ : /answers:\n.*\n/, `${property}\n`));
  await back(v, P);
  expect(v.text(P)).toContain(property.split('\n').at(-1)!);
  expect(v.text(DAY)).toBe(TEXT);
});

test('where deleted files are not kept, the piece is not deleted, and that is said first', async () => {
  const v = fakeVault({ [DAY]: TEXT });
  Object.assign(v.app.vault, { getConfig: (key: string) => (key === 'trashOption' ? 'none' : undefined) });
  await out(v);
  const { more, said } = await back(v, P);
  expect(more).toContain('Obsidian is set to delete files for good, so “The river” is left in the vault');
  expect(said).toContain('“The river” is still there');
  expect(v.text(DAY)).toBe(TEXT);
  expect(v.trash).toEqual([]);
  expect(v.text(P)).toContain('The green chair');
});

test('a record that was edited: it says that, and blames no earlier version', async () => {
  const v = fakeVault({ [DAY]: TEXT });
  await out(v);
  await edit(v, DAY, (t) => t.replace('"n":0', '"n":"0"'));
  for (const from of [P, DAY]) {
    const said = await refused(v, () => back(v, from));
    expect(said).toContain('graduated-asks in 2026-05-04 cannot be read');
    expect(said).not.toContain('earlier version');
  }
});

test('a way back that was stopped is known by the record, not by the words', async () => {
  const v = fakeVault({ [DAY]: TEXT, 'Notes/a.md': '[[2026-05-04#^aaa111]]\n' });
  await out(v);
  const { process } = v.app.vault;
  Object.assign(v.app.vault, { process: async (...a: Parameters<typeof process>) => {
    if (a[0].path !== DAY) throw new Error('EACCES');
    return process.apply(v.app.vault, a);
  } });
  expect((await back(v, P)).said).toContain('“a” could not be saved');
  Object.assign(v.app.vault, { process });
  // Written in after that: it is not known what is where, so nothing is taken.
  const stopped = v.notes();
  await edit(v, P, (t) => `${t}\nOn the train.\n`);
  expect(await refused(v, () => back(v, P))).toContain('written in since');
  const w = fakeVault(stopped);
  await back(w, DAY);
  expect(w.notes()).toEqual(fakeVault({ [DAY]: TEXT, 'Notes/a.md': '[[2026-05-04#^aaa111]]\n' }).notes());
  expect(w.trash).toEqual([P]);
});

test('words that stay, and words that went, still find each other', async () => {
  const v = fakeVault({ [DAY]: TEXT });
  await out(v);
  await edit(v, P, (t) => `${t.replace('It has one short leg.', 'It has one short leg. See [[#^mine1]].')}\n## Mine\n\nMy own words, on [[#^aaa111]]. ^mine1\n`);
  await back(v, P);
  expect(v.text(DAY)).toContain('It has one short leg. See [[Pieces/The river#^mine1]].');
  expect(v.text(P)).toContain('## Mine\n\nMy own words, on [[Sittings/2026-05-04#^aaa111]]. ^mine1');
});

/** The words are back, the Piece is not gone: the one note that links to it could not be saved. */
const stoppedBack = async (v: FakeVault) => {
  const { process } = v.app.vault;
  Object.assign(v.app.vault, { process: async (...a: Parameters<typeof process>) => {
    if (a[0].path === 'Notes/a.md') throw new Error('EACCES');
    return process.apply(v.app.vault, a);
  } });
  await back(v, P);
  Object.assign(v.app.vault, { process });
};
const LINKED = { 'Notes/a.md': '[[2026-05-04#^aaa111]]\n' };

test('stopped, and then a paragraph was taken out of the daily note: the piece has the only one, and stays', async () => {
  const v = fakeVault({ [DAY]: TEXT, ...LINKED });
  await out(v);
  await stoppedBack(v);
  await edit(v, DAY, (t) => t.replace('It has one short leg.\n\n', ''));
  expect(await refused(v, () => back(v, DAY))).toContain('do not all stand there as they were');
  once(v, 'It has one short leg.');
});

test('stopped: a place in the piece that did not go along stays with it', async () => {
  const v = fakeVault({ [DAY]: TEXT.replace('answers:', 'return-to:\n  - "[[Notes/a]]"\nanswers:'), ...LINKED });
  await out(v);
  await edit(v, P, (t) => t.replace('title:', 'return-to:\n  - "[[Notes/b]]"\ntitle:'));
  await stoppedBack(v);
  await back(v, DAY);
  expect(v.text(P)).toContain('[[Notes/b]]');
  expect(v.trash).toEqual([]);
});

test('stopped, and graduated once more under the same title: the words are out again, and nothing says that they are back', async () => {
  const v = fakeVault({ [DAY]: TEXT, ...LINKED });
  await out(v);
  await stoppedBack(v);
  await out(v);
  expect(await graduatesOf(v.app, v.file(DAY))).toMatchObject([{ done: false }]);
  await back(v, DAY);
  expect(v.text(DAY)).toBe(TEXT);
});

test('two open questions that read the same, merged into one note, and one was answered there: nothing says which', async () => {
  const v = fakeVault({ [DAY]: `## Asked\n\n${ask('one?', 'Bank/q#^k1', 'First. ^aaa111')}> [!ask] and then?\n> from [[Sittings/2026-05-04#^aaa111]]\n\n${ask('two?', 'Bank/q#^k2', 'Second. ^bbb222')}> [!ask] and then?\n> from [[Sittings/2026-05-04#^bbb222]]\n\n` });
  await out(v, [[0, 'One'], [1, 'Two']]);
  await merge(v, 'Pieces/Two.md', 'Pieces/One.md');
  await edit(v, 'Pieces/One.md', (t) => `${t.trimEnd()}\n\nWe left.\n`);
  for (const nth of [0, 1]) expect(await refused(v, () => back(v, 'Pieces/One.md', nth))).toContain('“and then?”');
});

test('an answer of one word that the essay has too, and its heading was rewritten: neither is taken', async () => {
  const v = fakeVault({ [DAY]: `## Asked\n\n${ask('did it rain?', 'Bank/q#^k1', 'Yes.')}` });
  await out(v);
  await edit(v, P, () => '---\ntitle: "The river"\n---\n## Chapter\n\nYes.\n\n## Rain\n\nYes.\n');
  expect(await refused(v, () => back(v, P))).toContain('has none of the block ids');
});

test('its words stand first under a heading of the essay, with other words below: nothing says where they end', async () => {
  const v = fakeVault({ [DAY]: TEXT });
  await out(v);
  await edit(v, P, () => '---\ntitle: "The river"\n---\nMy essay.\n\n## Chapter one\n\nThe green chair by the stove. ^aaa111\n\nThen it stopped.\n\n## why the stove?\n\nBecause the kitchen is warm. ^bbb222\n');
  expect(await refused(v, () => back(v, P))).toContain('“which chair is nearest?”');
});

test('its words stand in an essay without a heading: it does not say that they are not there', async () => {
  const v = fakeVault({ [DAY]: TEXT });
  await out(v, [[1, 'The river']]);
  await edit(v, P, () => '---\ntitle: "The river"\n---\nMy essay.\n\nMy sister, about the river. ^ccc333\n\nMore of it.\n');
  expect(await refused(v, () => back(v, P))).toContain('not certain which words in “The river” answer “who phoned last?”');
});

/** What a rename outside Obsidian does: the file has another name, and no link follows. */
const renamedOutside = async (v: FakeVault, from: string, to: string) => {
  const text = v.text(from);
  await v.app.fileManager.trashFile(v.file(from));
  await v.app.vault.create(to, text);
};
const NEW_NOTE = '---\ntitle: "The river"\ndate: 2026-05-04\n---\n## which chair is nearest?\n\nA new try at the same question.\n';

test('the piece was renamed outside Obsidian: it is not looked for, and the message says what to do; a new note under its name is left', async () => {
  const v = fakeVault({ [DAY]: TEXT });
  await out(v);
  await renamedOutside(v, P, 'Pieces/The river, old.md');
  expect(await refused(v, () => back(v, DAY))).toContain('If you renamed or moved it outside Obsidian, undo that first');
  await v.app.vault.create(P, NEW_NOTE);
  expect(await refused(v, () => back(v, DAY))).toContain('give the piece its name back, then try again');
  await v.app.fileManager.trashFile(v.file(P));
  await renamedOutside(v, 'Pieces/The river, old.md', P);
  await back(v, DAY);
  expect(v.text(DAY)).toBe(TEXT);
});

test('stopped after the words were back and the piece gone, and a new note has its name: only the record is ended', async () => {
  const v = fakeVault({ [DAY]: TEXT });
  await out(v);
  const plan = await planTakeBack(v.app, (await graduatesOf(v.app, v.file(P)))[0]!);
  const { process } = v.app.vault;
  let writes = 0;
  v.app.vault.process = ((...a: Parameters<typeof process>) => (++writes > 1 ? Promise.reject(new Error('full')) : process.apply(v.app.vault, a))) as typeof process;
  await takeBack(v.app, plan);
  v.app.vault.process = process;
  if (P in v.notes()) await v.app.fileManager.trashFile(v.file(P));
  await v.app.vault.create(P, NEW_NOTE);
  await back(v, DAY);
  expect(v.text(DAY)).toBe(TEXT);
  expect(v.text(P)).toBe(NEW_NOTE);
});

test('one title, question and answer in two folders: each goes back to its own place, from its own note', async () => {
  const text = `## Early\n\n${ask('Again?', 'Bank/q#^k1', 'Yes.')}## Later\n\n${ask('Again?', 'Bank/q#^k1', 'Yes.')}`;
  for (const [first, second] of [['Pieces/Yes.md', 'Else/Yes.md'], ['Else/Yes.md', 'Pieces/Yes.md']] as const) {
    const v = fakeVault({ [DAY]: text });
    const threads = threadsOf(text, () => false);
    await graduate(v.app, v.file(DAY), text, threads.map((thread, i) => ({ thread, title: 'Yes', folder: ['Pieces', 'Else'][i]! })));
    await edit(v, 'Else/Yes.md', (t) => `${t}\nThis belongs under Later.\n`);
    for (const from of [first, second]) expect((await back(v, from)).said).toBe('“Yes” is back in 2026-05-04. The piece is in the trash.');
    expect(noNewIds(v.text(DAY)).trimEnd()).toBe(`${text.trimEnd()}\n\nThis belongs under Later.`);
  }
});

test('a copy of the day whose record was deleted: it names the note that has it, and blames no earlier version', async () => {
  const v = fakeVault({ [DAY]: TEXT });
  await out(v);
  const copy = 'Sittings/2026-05-04 1.md';
  await v.app.vault.create(copy, v.text(DAY).replace(/graduated-asks.*\n/, ''));
  expect(await refused(v, () => back(v, copy))).toContain('Open “2026-05-04”');
  await v.app.fileManager.trashFile(v.file(DAY));
  const said = await refused(v, () => back(v, copy));
  expect(said).toContain('was deleted');
  expect(said).not.toContain('“2026-05-04”');
});

test('a paragraph that the owner moved under a heading of their own stays there, and no line says that it never left or is gone', async () => {
  const v = fakeVault({ [DAY]: TEXT });
  await out(v);
  await edit(v, P, (t) => `${t.replace('Because the kitchen is warm. ^bbb222\n', '')}\n## Mine\n\nBecause the kitchen is warm. ^bbb222\n`);
  expect((await back(v, P)).more).toBe('“why the stove?” goes back without an answer: “The river” has no words under it any more.\n“The river” stays in the vault, with 1 paragraph (5 words) that is not under a question of 2026-05-04 (“Because the kitchen is warm.”). Without that, it would go to the trash.');
  once(v, 'Because the kitchen is warm.');
});

/** All, some or none of the ids that left are in the piece. */
const IDS: [string, (piece: string) => string][] = [
  ['all ids', (t) => t],
  ['some ids', (t) => t.replace(' ^aaa111', '')],
  ['no ids', (t) => t.replace(/ \^(aaa111|bbb222)$/gm, '')],
];

test.each(IDS)('merged into its own daily note with %s: refused, nothing is doubled, and nobody is told to delete the daily note', async (_, change) => {
  const v = fakeVault({ [DAY]: TEXT });
  await out(v);
  await edit(v, P, change);
  await merge(v, P, DAY);
  const said = await refused(v, () => back(v, DAY));
  expect(said).toContain('“The river” was merged into 2026-05-04, so its words stand there already');
  expect(said).not.toMatch(/delete/i);
});

test.each(IDS)('a backup of the piece with %s, and the piece written anew without: the backup is not taken for it', async (_, change) => {
  const v = fakeVault({ [DAY]: TEXT });
  await out(v);
  const copy = 'Pieces/The river 1.md';
  await v.app.vault.create(copy, change(v.text(P)));
  await edit(v, P, (t) => t.replace(/## which[\s\S]*/, 'A fresh start.\n'));
  for (const from of [DAY, P]) expect(await refused(v, () => back(v, from))).toContain('“The river” has none of the block ids');
  await refused(v, () => back(v, copy));
  await v.app.fileManager.trashFile(v.file(P));
  for (const from of [DAY, copy]) await refused(v, () => back(v, from));
});

test('no id, every word written anew, and another title: it says how to do it by hand, and that is true', async () => {
  const v = fakeVault({ [DAY]: TEXT });
  await out(v);
  await edit(v, P, (t) => t.replace(/ \^\w+$/gm, '').replace('green', 'red').replace('warm', 'cold').replace(/title: .*/, 'title: The stream'));
  expect(await refused(v, () => back(v, DAY))).toContain('move the words back by hand: their questions are in the property graduated-asks of 2026-05-04.');
  expect(JSON.stringify(v.frontmatter(DAY)['graduated-asks'])).toContain('which chair is nearest?');
});

test('an answer without an id goes back when its question stands there once, and not when it stands twice', async () => {
  const text = `${ask('First?', 'Bank/q#^k1', 'One. ^aa1')}${ask('Second?', 'Sittings/2026-05-04#^aa1', '| a |\n|---|\n| b |')}`;
  for (const twice of [false, true]) {
    const v = fakeVault({ [DAY]: text });
    await out(v);
    await edit(v, P, (t) => `${t.replace('| b |', '| c |')}${twice ? '\n## Second?\n\nMine.\n' : ''}`);
    if (twice) {
      expect(await refused(v, () => back(v, P))).toContain('“Second?”');
      continue;
    }
    await back(v, P);
    expect(v.text(DAY)).toBe(text.replace('| b |', '| c |'));
  }
});

test('a heading that the owner took out: nothing says where the words begin, so it refuses', async () => {
  const v = fakeVault({ [DAY]: TEXT });
  await out(v);
  await edit(v, P, (t) => t.replace('## why the stove?\n\n', ''));
  expect(await refused(v, () => back(v, P))).toContain('Put the question back as a heading (## and the question) above its words');
});

test('two paragraphs joined: the list says only what is known', async () => {
  const v = fakeVault({ [DAY]: TEXT.replace('stove. ^aaa111\n\nIt has one short leg.', 'stove.\n\nIt has one short leg. ^aaa111') });
  await out(v);
  await edit(v, P, (t) => t.replace('stove.\n\nIt', 'stove. It'));
  const { more } = await back(v, P);
  expect(more).toContain('3 paragraphs left 2026-05-04, and 2 go back: some were joined, deleted or moved in “The river”.');
  expect(more).not.toContain('not under');
});

test.each(['###', '####'])('a %s heading written in the piece: the list names it, and it leaves again with all the words below it', async (level) => {
  const v = fakeVault({ [DAY]: TEXT });
  await out(v);
  const heading = `stove. ^aaa111\n\n${level} On the bank\n\nIt has`;
  await edit(v, P, (t) => t.replace('stove. ^aaa111\n\nIt has', heading));
  expect((await back(v, P)).more).toBe('“On the bank” is a heading that did not leave 2026-05-04. It goes back with the answer, and so do the words below.');
  const now = TEXT.replace('stove. ^aaa111\n\nIt has', heading);
  expect(v.text(DAY)).toBe(now);
  await out(v);
  expect(v.text(P)).toContain(`${heading} one short leg.\n\n## why the stove?`);
  expect(v.text(DAY)).not.toContain('It has one short leg.');
  expect((await back(v, P)).more).toBe('');
  expect(v.text(DAY)).toBe(now);
});

test('half of the daily note is on disk, because another program is writing it: nothing is written', async () => {
  const v = fakeVault({ [DAY]: TEXT });
  await out(v);
  const plan = await planTakeBack(v.app, (await graduatesOf(v.app, v.file(DAY)))[0]!);
  await edit(v, DAY, (t) => t.slice(0, -12));
  expect(await refused(v, () => takeBack(v.app, plan))).toContain('was being written by another program, so nothing was taken back');
});

/** A sync that puts an older text of the daily note back while the links in another note are changed: after the words were seen to stand, before the piece goes. */
const oldDayBackDuringLinks = (v: FakeVault, old: string) => {
  const { vault } = v.app;
  const process = vault.process.bind(vault);
  vault.process = async (file, change, ...rest) => {
    const now = await process(file, change, ...rest);
    if (file.path === 'Notes/o.md') await process(v.file(DAY), () => old);
    return now;
  };
  return () => { vault.process = process; };
};

test('a sync puts the old daily note back while links are changed: the piece stays', async () => {
  const v = fakeVault({ [DAY]: TEXT, 'Notes/o.md': 'x [[2026-05-04#^aaa111]]\n' });
  await out(v);
  const stop = oldDayBackDuringLinks(v, v.text(DAY));
  const said = await back(v, DAY).then((r) => r.said, (e: Error) => e.message);
  stop();
  expect(v.trash).toHaveLength(0);
  expect(said).toContain('it is not certain that they all stand there. “The river” is still there too');
  await back(v, DAY);
  expect(v.text(DAY)).toBe(TEXT);
});

test('the same when it goes on after a stop', async () => {
  const v = fakeVault({ [DAY]: TEXT, 'Notes/o.md': 'x [[2026-05-04#^aaa111]]\n' });
  await out(v);
  const old = v.text(DAY);
  const trash = v.app.fileManager.trashFile;
  v.app.fileManager.trashFile = async () => { throw new Error('EACCES'); };
  await back(v, DAY);
  v.app.fileManager.trashFile = trash;
  await edit(v, 'Notes/o.md', () => 'x [[Pieces/The river#^aaa111]]\n');
  const stop = oldDayBackDuringLinks(v, old);
  await back(v, DAY).catch(() => null);
  stop();
  expect(v.trash).toHaveLength(0);
});

test('a sync puts the old daily note back while the piece goes to the trash: it says where the words are', async () => {
  const v = fakeVault({ [DAY]: TEXT });
  await out(v);
  const old = v.text(DAY);
  const trash = v.app.fileManager.trashFile.bind(v.app.fileManager);
  v.app.fileManager.trashFile = async (file) => { await trash(file); await edit(v, DAY, () => old); };
  const { said } = await back(v, DAY);
  expect(said).toContain('put an older 2026-05-04 back');
  expect(said).toContain('Put “The river” back from the trash');
  expect(said).not.toContain('is back in 2026-05-04');
});

// ---------------------------------------------------------------------------
// Never finished, so without an id: draw, write, graduate.

const TABLE = '| a | b |\n|---|---|\n| c | d |';
const UNFINISHED = `## Asked\n\n${ask('First?', 'Bank/q#^k1', 'One line.\nAnd one more.\n\nThen this.')}${ask('Second?', 'Bank/q#^k2', TABLE)}## Closing\n`;

test('an answer that was never finished gets its id in the one write that makes the piece, where Finish puts it, and can be taken back', async () => {
  const v = fakeVault({ [DAY]: UNFINISHED });
  await out(v);
  expect(v.writes.map((w) => w.path)).toEqual([P, DAY]);
  const id = /And one more\. \^([a-z0-9]{6})\n\nThen this\.\n$/.exec(v.text(P))?.[1];
  expect(id).toBeDefined();
  const { more, said } = await back(v, P);
  expect([more, said]).toEqual(['', '“The river” is back in 2026-05-04. The piece is in the trash.']);
  expect(v.text(DAY)).toBe(UNFINISHED.replace('And one more.', `And one more. ^${id}`));
});

test('once it is back it reads as before: nobody finished it, its question is open to Finish, and Finish keeps the id', async () => {
  const v = fakeVault({ [DAY]: UNFINISHED, 'Bank/q.md': '- First? ^k1\n- Second? ^k2\n' });
  await out(v);
  await back(v, P);
  const [first] = asksIn(v.app, v.file(DAY), v.text(DAY));
  expect([first!.answered, keptId(first!)]).toEqual([false, null]);
  const id = /more\. \^(\w+)/.exec(v.text(DAY))![1]!;
  expect(await markAnswered(v.app, v.file(DAY), first!)).toMatchObject({ kind: 'ok', ref: { blockId: id } });
  expect(keptId(asksIn(v.app, v.file(DAY), v.text(DAY))[0]!)).toBe(id);
});

test('an answer that cannot carry an id gets none and keeps its words; alone in a piece, that piece is not taken back, and it says so', async () => {
  const v = fakeVault({ [DAY]: UNFINISHED });
  const threads = threadsOf(UNFINISHED, () => false);
  const { pieces, canGoBack } = await graduate(v.app, v.file(DAY), UNFINISHED, threads.map((thread, i) => ({ thread, title: `P${i}`, folder: 'Pieces' })));
  expect(v.text('Pieces/P1.md')).toEndWith(`## Second?\n\n${TABLE}\n`);
  expect([pieces.length, canGoBack.map((f) => f.path)]).toEqual([2, ['Pieces/P0.md']]);
  const said = await refused(v, () => back(v, 'Pieces/P1.md'));
  expect(said).toContain('None of the words that left 2026-05-04 for “P1” could carry a block id');
  expect(said).toContain('move the words back by hand: their questions are in the property graduated-asks');
});

test('another question from the same source is finished already: with an id this answer would read as finished too, so it gets none', async () => {
  const v = fakeVault({ [DAY]: `---\nanswers:\n  - "[[Bank/q#^k1]]"\n---\n${ask('First?', 'Bank/q#^k1', 'One. ^aa1')}${ask('First?', 'Bank/q#^k1', 'Not finished.')}` });
  await out(v, [[1, 'The river']]);
  expect(v.text(P)).toContain('\nNot finished.\n');
});

test('an id further down in the answer is enough: no second one', async () => {
  const v = fakeVault({ [DAY]: ask('First?', 'Bank/q#^k1', 'One.\n\nTwo. ^mine1') });
  await out(v);
  expect(v.text(P)).toEndWith('One.\n\nTwo. ^mine1\n');
  await back(v, P);
  expect(v.trash).toHaveLength(1);
});

test('the same words twice get two ids, also when one of them is out already', async () => {
  const text = `${ask('First?', 'Bank/q#^k1', 'Yes.')}${ask('Then?', 'Bank/q#^k2', 'Yes.')}${ask('Third?', 'Bank/q#^k3', 'Yes.')}`;
  const v = fakeVault({ [DAY]: text });
  await out(v, [[0, 'A'], [1, 'B']]);
  await out(v, [[0, 'C']]);
  const ids = ['A', 'B', 'C'].map((n) => /Yes\. \^(\w+)/.exec(v.text(`Pieces/${n}.md`))?.[1]);
  expect(new Set(ids).size).toBe(3);
  for (const n of ['B', 'A', 'C']) await back(v, `Pieces/${n}.md`);
  expect(noNewIds(v.text(DAY)).trimEnd()).toBe(text.trimEnd());
});

test('the same question twice, and no ids: back when nothing stands under either, refused when words do', async () => {
  const twice = (answer: string): string => ask('First?', 'Bank/q#^k1', 'One.') + ask('Why?', '2026-05-04#^x', answer) + ask('Why?', '2026-05-04#^x', answer);
  for (const [answer, ok] of [['', true], [TABLE, false]] as const) {
    const v = fakeVault({ [DAY]: twice(answer).replace('One.', 'One. ^x') });
    await out(v);
    if (ok) {
      await back(v, P);
      expect(v.trash).toHaveLength(1);
    } else expect(await refused(v, () => back(v, P))).toContain('It is not certain which words in “The river” answer “Why?”');
  }
});

test('stopped after the piece was made: graduating again finds its copy, for the id is the same', async () => {
  const v = fakeVault({ [DAY]: UNFINISHED });
  const { process } = v.app.vault;
  v.app.vault.process = async () => { throw new Error('full'); };
  await out(v).catch(() => null);
  v.app.vault.process = process;
  const made = v.text(P);
  await out(v);
  expect(v.text(P)).toBe(made);
  expect(v.text(DAY)).not.toContain('One line.\n');
});

test('blanks at the end of the line, and Windows line endings: the id stands where Finish puts it', async () => {
  for (const [text, line] of [[UNFINISHED.replace('one more.', 'one more.  '), 'one more.   ^'], [UNFINISHED.replace(/\n/g, '\r\n'), 'one more. ^'], [ask('First?', 'Bank/q#^k1', 'One.  '), 'One.   ^']] as const) {
    const v = fakeVault({ [DAY]: text });
    await out(v);
    expect(v.text(P)).toContain(line);
    await back(v, P);
    expect(v.text(DAY).replace(/ \^[a-z0-9]{6}(?=\r?$)/gm, '')).toBe(text);
  }
});

test('the same question twice, without ids, and one section is gone: not certain which', async () => {
  const v = fakeVault({ [DAY]: ask('First?', 'Bank/q#^k1', 'One. ^x') + ask('Why?', '2026-05-04#^x', TABLE) + ask('Why?', '2026-05-04#^x', TABLE) });
  await out(v);
  await edit(v, P, (text) => text.slice(0, text.lastIndexOf('## Why?')));
  expect(await refused(v, () => back(v, P))).toContain('answer “Why?”');
});

// ---------------------------------------------------------------------------
// Where an answer ends: at a heading that is not below its section.

test('questions under a ### heading: the next ### ends the answer, and a #### is a part of it', async () => {
  const v = fakeVault({ [DAY]: `## Day\n\n### Asked\n\n${ask('First?', 'Bank/q#^k1', 'One. ^k9\n\n#### Below\n\nMore.')}### Closing\n\nMine.\n` });
  await out(v);
  expect(v.text(P)).toEndWith('## First?\n\nOne. ^k9\n\n#### Below\n\nMore.\n');
  expect(v.text(DAY)).toEndWith('### Asked\n\n### Closing\n\nMine.\n');
});

test('a ### heading right above the next question is that question\u2019s: it stays', async () => {
  const v = fakeVault({ [DAY]: `## Asked\n\n${ask('First?', 'Bank/q#^k1', 'One. ^k9')}### Evening\n\n${ask('Second?', 'Bank/q#^k2', 'Two. ^k8')}` });
  await out(v, [[0, 'The river']]);
  expect(v.text(P)).not.toContain('Evening');
  expect(v.text(DAY)).toContain(`### Evening\n\n> [!ask] Second?`);
});

test('a new question goes below an answer with a heading in it, not into it', () => {
  const day = `## Asked\n\n${ask('First?', 'Bank/q#^k1', 'One.\n\n### Below\n\nMore.')}`;
  expect(appendAsk(day, 'Next?', 'Bank/q#^k2').text.indexOf('Next?')).toBeGreaterThan(day.indexOf('More.'));
});
