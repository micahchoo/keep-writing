import { describe, expect, test } from 'bun:test';
import { graduate } from '../src/graduation';
import type { PieceChoice } from '../src/graduation';
import { Interview } from '../src/interview';
import { Refused } from '../src/refusal';
import { DEFAULT_SETTINGS } from '../src/settings';
import { threadsOf } from '../src/threads';
import { fakeVault } from './fake-vault';

// Graduation: a Thread of a Sitting leaves it and becomes a Piece. The owner's
// words move verbatim, block ids and all; the questions become headings; every
// link to a block that moved follows it. The Sitting stays as the day's record
// and names where its words went.

const BODY = [
  '## Asked',
  '',
  '> [!ask] what are you saving up for?',
  '> from [[Bank/q#^b1]]',
  '',
  'A house by the river. ^a1',
  '',
  '> [!ask] how can you be more open?',
  '> from [[Bank/q#^b2]]',
  '',
  'I said yes to the dinner. ^a2',
  '',
  '> [!ask] why the river?',
  '> from [[Sittings/2026-09-15#^a1]]',
  '',
  'Because it keeps moving. ^a3',
  '',
  'And I do not.',
  '',
  '> [!ask] what moves you, then?',
  '> from [[Sittings/2026-09-15#^a3]]',
  '',
  'People who stay. ^a4',
  '',
  '## Closing',
  '',
  '> [!ask] where should we pick up?',
  '> from [[Bank/closing#^x-005]]',
  '',
].join('\n');

const FRONT = ['---', 'answers:', '  - "[[Bank/q#^b1]]"', '  - "[[Bank/q#^b2]]"', '  - "[[Sittings/2026-09-15#^a1]]"', '  - "[[Sittings/2026-09-15#^a3]]"', '---', ''].join('\n');
const SITTING = 'Sittings/2026-09-15.md';

function vault() {
  return fakeVault({
    [SITTING]: FRONT + BODY,
    'me.md': '---\nnext: "[[Sittings/2026-09-15#^a4]]"\n---\n\nThe self.\n',
    'Sittings/2026-09-20.md': '## Asked\n\n> [!ask] what still moves?\n> from [[Sittings/2026-09-15#^a3]]\n> ![[Sittings/2026-09-15#^a3]]\n\nThe dinner, ![[Sittings/2026-09-15#^a2]]\n',
    'Pieces/old.md': 'An older Piece.\n',
  });
}

const here = (path: string) => path === 'Sittings/2026-09-15';
const bookmark = (ref: string) => ref === 'Bank/closing#^x-005';

function setUp() {
  const v = vault();
  const snapshot = v.text(SITTING);
  const [river, open] = threadsOf(snapshot, here, bookmark);
  const run = (choices: (Omit<PieceChoice, 'thread'> & { thread?: PieceChoice['thread'] })[]) =>
    graduate(v.app, v.file(SITTING), snapshot, choices.map((c) => ({ thread: river!, ...c })));
  return { v, snapshot, river: river!, open: open!, run };
}

describe('a thread becomes a Piece', () => {
  test('the questions become headings and the answers move verbatim', async () => {
    const { v, run } = setUp();
    await run([{ title: 'The river', folder: 'Pieces' }]);
    expect(v.text('Pieces/The river.md')).toEndWith([
      '## what are you saving up for?',
      '',
      'A house by the river. ^a1',
      '',
      '## why the river?',
      '',
      'Because it keeps moving. ^a3',
      '',
      'And I do not.',
      '',
      '## what moves you, then?',
      '',
      'People who stay. ^a4',
      '',
    ].join('\n'));
  });

  test('it is read as a Piece: its title, its date, and what it answers', async () => {
    const { v, run } = setUp();
    await run([{ title: 'The river', folder: 'Pieces' }]);
    expect(v.frontmatter('Pieces/The river.md')).toEqual({
      title: 'The river',
      date: '2026-09-15',
      answers: ['[[Bank/q#^b1]]', '[[Pieces/The river#^a1]]', '[[Pieces/The river#^a3]]'],
    });
  });

  test('the Sitting keeps the rest of the day and names where the words went', async () => {
    const { v, run } = setUp();
    await run([{ title: 'The river', folder: 'Pieces' }]);
    const left = v.text(SITTING);
    expect(left).not.toContain('A house by the river');
    expect(left).not.toContain('People who stay');
    expect(left).toContain('I said yes to the dinner. ^a2');
    expect(left).toContain('## Closing');
    expect(v.frontmatter(SITTING)).toEqual({ answers: ['[[Bank/q#^b2]]'], graduated: ['[[Pieces/The river]]'], 'graduated-asks': expect.any(Object) });
  });

  test('a heading the owner chose replaces its question; a blank one keeps the question', async () => {
    const { v, run } = setUp();
    await run([{ title: 'The river', folder: 'Pieces', headings: ['Saving up', ' ', 'What moves me'] }]);
    const text = v.text('Pieces/The river.md');
    expect(text).toContain('## Saving up\n');
    expect(text).toContain('## why the river?\n');
    expect(text).toContain('## What moves me\n');
  });

  test('two threads become two Pieces', async () => {
    const { v, open, run } = setUp();
    await run([{ title: 'The river', folder: 'Pieces' }, { thread: open, title: 'Saying yes', folder: 'Pieces' }]);
    expect(v.text('Pieces/Saying yes.md')).toEndWith('## how can you be more open?\n\nI said yes to the dinner. ^a2\n');
    expect(v.frontmatter(SITTING)['graduated']).toEqual(['[[Pieces/The river]]', '[[Pieces/Saying yes]]']);
    expect(v.frontmatter(SITTING)['answers']).toBeUndefined();
  });
});

describe('links follow the words', () => {
  test('a link to a moved block, in any note and in any form, points at the Piece', async () => {
    const { v, run } = setUp();
    await run([{ title: 'The river', folder: 'Pieces' }]);
    expect(v.frontmatter('me.md')['next']).toBe('[[Pieces/The river#^a4]]');
    const later = v.text('Sittings/2026-09-20.md');
    expect(later).toContain('> from [[Pieces/The river#^a3]]');
    expect(later).toContain('> ![[Pieces/The river#^a3]]');
  });

  test('a link to a block that stayed is not touched', async () => {
    const { v, run } = setUp();
    await run([{ title: 'The river', folder: 'Pieces' }]);
    expect(v.text('Sittings/2026-09-20.md')).toContain('![[Sittings/2026-09-15#^a2]]');
  });
});

describe('refusals write nothing', () => {
  test('a title already taken in that folder', async () => {
    const { v, run } = setUp();
    await expect(run([{ title: 'old', folder: 'Pieces' }])).rejects.toBeInstanceOf(Refused);
    expect(v.writes).toEqual([]);
  });

  test('two Pieces given the same title', async () => {
    const { v, open, run } = setUp();
    await expect(run([{ title: 'River', folder: 'Pieces' }, { thread: open, title: 'River', folder: 'Pieces' }])).rejects.toBeInstanceOf(Refused);
    expect(v.writes).toEqual([]);
  });

  test('no title', async () => {
    const { v, run } = setUp();
    await expect(run([{ title: '  ', folder: 'Pieces' }])).rejects.toBeInstanceOf(Refused);
    expect(v.writes).toEqual([]);
  });

  test('a Sitting that changed after it was read: the Pieces already made are taken back', async () => {
    const { v, run } = setUp();
    await v.app.vault.process(v.file(SITTING), (text) => text.replace('And I do not.', 'And I do not, yet.'));
    const edited = v.text(SITTING);
    await expect(run([{ title: 'The river', folder: 'Pieces' }])).rejects.toBeInstanceOf(Refused);
    expect(v.app.vault.getFileByPath('Pieces/The river.md')).toBeNull();
    expect(v.text(SITTING)).toBe(edited);
    expect(v.frontmatter('me.md')['next']).toBe('[[Sittings/2026-09-15#^a4]]');
  });
});

describe('another program writes the Sitting in the moment in which the Piece is made', () => {
  const during = (change: (text: string) => string) => {
    const { v, run } = setUp();
    const { create } = v.app.vault;
    v.app.vault.create = async (path, data) => {
      const file = await create.call(v.app.vault, path, data);
      await v.app.vault.process(v.file(SITTING), change);
      return file;
    };
    return { v, run };
  };
  const count = (v: ReturnType<typeof vault>, words: string) => Object.values(v.notes()).join('\n').split(words).length - 1;

  test.each([
    ['a line at the end', (t: string) => `${t}From the phone.\n`],
    ['a line at the top', (t: string) => t.replace('## Asked', 'From the phone.\n\n## Asked')],
    ['an answer above', (t: string) => t.replace('I said yes to the dinner. ^a2', 'I said yes to the dinner. ^a2\n\nFrom the phone.')],
    ['a property', (t: string) => t.replace('---\n', '---\nmood: calm\n').replace('## Closing', '## Closing\n\nFrom the phone.')],
  ])('%s: the words leave once, and the line stays in the Sitting', async (_, change) => {
    const { v, run } = during(change);
    await run([{ title: 'The river', folder: 'Pieces' }]);
    for (const words of ['A house by the river.', 'Because it keeps moving.', 'And I do not.', 'People who stay.', 'I said yes to the dinner.', 'From the phone.']) expect([words, count(v, words)]).toEqual([words, 1]);
    expect(v.text(SITTING)).toContain('From the phone.');
    expect(v.text('Pieces/The river.md')).toContain('Because it keeps moving. ^a3\n\nAnd I do not.');
    expect(v.frontmatter(SITTING)['graduated']).toEqual(['[[Pieces/The river]]']);
  });

  test('a line below an answer that leaves: it goes along, and stands once', async () => {
    const { v, run } = during((t) => t.replace('And I do not.', 'And I do not.\n\nFrom the phone.'));
    await run([{ title: 'The river', folder: 'Pieces' }]);
    expect(v.text('Pieces/The river.md')).toContain('And I do not.\n\nFrom the phone.');
    expect(count(v, 'From the phone.')).toBe(1);
    expect(count(v, 'And I do not.')).toBe(1);
  });

  test('the answer itself is changed: it stays in the Sitting, and the message names the copy', async () => {
    const { v, run } = during((t) => t.replace('And I do not.', 'And I do.'));
    await expect(run([{ title: 'The river', folder: 'Pieces' }])).rejects.toThrow(/changed at that moment.*"The river" is a copy/);
    expect(v.text(SITTING)).toContain('And I do.');
    expect(v.frontmatter(SITTING)['graduated']).toBeUndefined();
  });

  test('two graduations at once: the second begins when the first has ended, and refuses', async () => {
    const { v } = setUp();
    const interview = new Interview({ app: v.app, settings: { ...DEFAULT_SETTINGS, writingFolders: ['Pieces'] } } as never, { settle: async () => {} } as never);
    const { snapshot, threads } = await interview.graduation(v.file(SITTING));
    const choices = threads.slice(0, 1).map((thread) => ({ thread, title: 'The river', folder: 'Pieces', headings: [] }));
    const done = await Promise.allSettled([interview.graduate(v.file(SITTING), snapshot, choices), interview.graduate(v.file(SITTING), snapshot, choices)]);
    expect(done.map((d) => d.status)).toEqual(['fulfilled', 'rejected']);
    expect(count(v, 'And I do not.')).toBe(1);
  });

  test('the Piece went to the trash meanwhile: the words stay in the Sitting', async () => {
    const { v, run } = during((t) => `${t}From the phone.\n`);
    // While the graduation waits for the note to be still.
    setTimeout(() => void v.app.fileManager.trashFile(v.file('Pieces/The river.md')), 80);
    await expect(run([{ title: 'The river', folder: 'Pieces' }])).rejects.toThrow();
    expect(count(v, 'And I do not.')).toBe(1);
    expect(v.text(SITTING)).toContain('And I do not.');
  });

  test('a program puts the note back that it had read before: the words leave it all the same', async () => {
    const { v, run } = setUp();
    const { process } = v.app.vault;
    let times = 0;
    v.app.vault.process = async (file, change) => {
      const before = v.text(file.path);
      const text = await process.call(v.app.vault, file, change);
      if (file.path === SITTING && times++ === 0) setTimeout(() => { void process.call(v.app.vault, file, () => `${before}From the phone.\n`); }, 30);
      return text;
    };
    await run([{ title: 'The river', folder: 'Pieces' }]);
    expect(count(v, 'A house by the river.')).toBe(1);
    expect(count(v, 'From the phone.')).toBe(1);
  });
});

test('the file is named by the title, less what a file name cannot hold; the title keeps it all', async () => {
  const { v, run } = setUp();
  await run([{ title: 'River: why?', folder: 'Pieces' }]);
  expect(v.app.vault.getFileByPath('Pieces/River why.md')).not.toBeNull();
  expect(v.frontmatter('Pieces/River why.md')['title']).toBe('River: why?');
});
