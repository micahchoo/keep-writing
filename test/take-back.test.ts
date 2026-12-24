import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { graduate } from '../src/graduation';
import type { PieceChoice } from '../src/graduation';
import { Refused } from '../src/refusal';
import { Interview } from '../src/interview';
import type { InterviewHost, InterviewSurface } from '../src/interview';
import { DEFAULT_SETTINGS } from '../src/settings';
import { graduatesOf, planTakeBack, takeBack } from '../src/take-back';
import type { Graduate } from '../src/take-back';
import { threadsOf } from '../src/threads';
import { fakeVault, mulberry32 } from './fake-vault';
import type { FakeVault } from './fake-vault';

// Taking a graduation back: the vault is as if the thread had not left, with
// all that was written since kept.

// The second look at a written note comes 150 ms later. Nothing else writes here.
const { setTimeout: later } = globalThis;
beforeAll(() => { globalThis.setTimeout = ((job: () => void) => later(job, 0)) as unknown as typeof setTimeout; });
afterAll(() => { globalThis.setTimeout = later; });

const DAY = 'Sittings/2026-09-15.md';
const ask = (question: string, from: string, more = '') => `> [!ask] ${question}\n> from [[${from}]]\n${more}`;
const BODY = [
  'Woke early.',
  '',
  '## Asked',
  '',
  ask('what are you saving up for?', 'Bank/q#^b1', '> due: 2026-10-01\n'),
  'A house by the river. ^a1',
  '',
  ask('how can you be more open?', 'Bank/q#^b2'),
  'I said yes to the dinner. ^a2',
  '',
  '',
  ask('why the river?', '2026-09-15#^a1', '> ![[2026-09-15#^a1]]\n'),
  'Because it keeps moving. ^a3',
  '',
  '- and I',
  '  - do not',
  '',
  '| a | b |',
  '|---|---|',
  '| [[2026-09-15#^a2\\|dinner]] | 🌊 नदी |',
  '',
  ask('what moves you, then?', 'Sittings/2026-09-15#^a3'),
  '## Closing',
  '',
  'See [[2026-09-15#^a3|that]] and [[#^a1]].',
  '',
].join('\n');
const FRONT = "---\n# mine\nmood: 'calm' # really\nanswers:\n  - '[[Bank/q#^b1]]' # first\n  - \"[[Bank/q#^b2]]\"\n  - \"[[Sittings/2026-09-15#^a1]]\"\ntags: [a, b]\n---\n";
const NOTES = {
  [DAY]: FRONT + BODY,
  'Bank/q.md': '---\nkind: bank\n---\n- what are you saving up for? ^b1\n- how can you be more open? ^b2\n',
  'Notes/later.md': 'The dinner, ![[2026-09-15#^a2]], and [[Sittings/2026-09-15#^a3]], and [[2026-09-15#^a3]]. `[[2026-09-15#^a1]]`\n',
};

const threads = (v: FakeVault, day = DAY) => threadsOf(v.text(day), (path) => v.app.metadataCache.getFirstLinkpathDest(path, day)?.path === day);
const graduateOne = async (v: FakeVault, root: string, title: string, more: Partial<PieceChoice> = {}, day = DAY) => {
  const thread = threads(v, day).find((t) => t.asks[0]?.question === root);
  if (!thread) throw new Error(`no thread ${root}`);
  return (await graduate(v.app, v.file(day), v.text(day), [{ thread, title, folder: 'Pieces', ...more }])).pieces[0]!;
};
const back = async (v: FakeVault, from: string, piece?: string) => {
  const found = await graduatesOf(v.app, v.file(from));
  const one = (piece ? found.find((g) => g.piece?.path === piece) : found[0]) as Graduate;
  const plan = await planTakeBack(v.app, one);
  return { more: plan.more, ...(await takeBack(v.app, plan)) };
};
const edit = (v: FakeVault, path: string, change: (text: string) => string) => v.app.vault.process(v.file(path), (text) => {
  const now = change(text);
  if (now === text) throw new Error(`the edit of ${path} changed nothing`);
  return now;
});
const RIVER = 'what are you saving up for?';
const OPEN = 'how can you be more open?';
const refusal = async (job: Promise<unknown>): Promise<string> => {
  try {
    await job;
  } catch (e) {
    expect(e).toBeInstanceOf(Refused);
    return (e as Error).message;
  }
  throw new Error('it was not refused');
};

describe('nothing was written since', () => {
  test('every note is as it was, to the byte, and nothing is asked', async () => {
    const v = fakeVault(NOTES);
    await graduateOne(v, RIVER, 'The river');
    expect(v.text(DAY)).not.toContain('A house by the river');
    expect(v.text('Notes/later.md')).toContain('[[Pieces/The river#^a3]]');
    const { more, said } = await back(v, 'Pieces/The river.md');
    expect(v.notes()).toEqual(fakeVault(NOTES).notes());
    expect(more).toEqual([]);
    expect(said).toBe('“The river” is back in 2026-09-15. The piece is in the trash.');
    expect(v.trash).toEqual(['Pieces/The river.md']);
  });

  test.each([
    ['Windows line endings', (t: string) => t.replace(/\n/g, '\r\n')],
    ['no properties', (t: string) => t.replace(FRONT, '')],
    ['no line ending at the end', (t: string) => t.trimEnd()],
    ['ends in an open question', (t: string) => t.slice(0, t.indexOf('## Closing'))],
    ['ends in a callout', (t: string) => t.slice(0, t.indexOf('## Closing')).trimEnd()],
    ['answers on one line', (t: string) => t.replace(/answers:\n(.*\n){3}/, "answers: ['[[Bank/q#^b1]]', \"[[Bank/q#^b2]]\"] # both\n")],
    ['every answer leaves', (t: string) => t.replace('  - "[[Bank/q#^b2]]"\n', '')],
    ['pieces from before', (t: string) => t.replace('tags:', "graduated: ['[[Pieces/old]]']\ntags:")],
  ])('%s', async (_, change) => {
    const notes = { ...NOTES, [DAY]: change(NOTES[DAY] as string) };
    const v = fakeVault(notes);
    await graduateOne(v, RIVER, "Ana's river: why?");
    await back(v, DAY);
    expect(v.notes()).toEqual(fakeVault(notes).notes());
  });

  test('a heading chosen in the form goes with the graduation', async () => {
    const v = fakeVault(NOTES);
    await graduateOne(v, RIVER, 'The river', { headings: ['Saving', 'River', ''] });
    expect((await back(v, DAY)).more).toEqual([]);
    expect(v.notes()).toEqual(fakeVault(NOTES).notes());
  });

  test('two that left, in every order out and back', async () => {
    for (const out of [[RIVER, OPEN], [OPEN, RIVER]]) for (const first of [0, 1]) {
      const v = fakeVault(NOTES);
      const made = [await graduateOne(v, out[0]!, 'One'), await graduateOne(v, out[1]!, 'Two')].map((f) => f.path);
      await back(v, DAY, made[first]);
      await back(v, DAY, made[1 - first]);
      expect(v.notes()).toEqual(fakeVault(NOTES).notes());
    }
  });
});

describe('the time after it', () => {
  test('what was written in the piece goes back under its question', async () => {
    const v = fakeVault(NOTES);
    await graduateOne(v, RIVER, 'The river');
    await edit(v, 'Pieces/The river.md', (t) => t.replace('A house by the river.', 'A small house by the river.').replace('- and I', 'It is brown in June.\n\n- and I'));
    const { more } = await back(v, 'Pieces/The river.md');
    expect(v.text(DAY)).toBe((NOTES[DAY] as string).replace('A house by the river.', 'A small house by the river.').replace('- and I', 'It is brown in June.\n\n- and I'));
    expect(more).toEqual(['2 paragraphs (11 words) in “The river” were written or changed since it graduated. They go back to 2026-09-15 too: “A small house by the river. It is brown…”']);
  });

  test('an open question answered in the piece goes back; an opening and a new section did not leave the note, and stay', async () => {
    const v = fakeVault(NOTES);
    await graduateOne(v, RIVER, 'The river');
    await edit(v, 'Pieces/The river.md', (t) => `${t.replace(/## what are/, 'An opening.\n\n## what are')}People who stay.\n\n## Later\n\nIt rained.\n`);
    await back(v, DAY);
    const text = v.text(DAY);
    expect(text).toContain('> due: 2026-10-01\n\nA house by the river. ^a1\n');
    expect(text).toContain('> from [[Sittings/2026-09-15#^a3]]\n\nPeople who stay.\n\n## Closing');
    expect(v.text('Pieces/The river.md')).toBe('---\ntitle: "The river"\ndate: 2026-09-15\n---\nAn opening.\n\n## Later\n\nIt rained.\n');
    expect(v.trash).toEqual([]);
  });

  test('what was written in the daily note stays, and the thread stands above a question drawn since', async () => {
    const v = fakeVault(NOTES);
    await graduateOne(v, RIVER, 'The river');
    await edit(v, DAY, (t) => t.replace('Woke early.', 'Woke early. Then slept.').replace('\n## Closing', `\n${ask('who phoned?', 'Bank/q#^b9')}\nMy aunt.\n\n## Closing`));
    await back(v, DAY);
    expect(v.text(DAY)).toBe((NOTES[DAY] as string).replace('Woke early.', 'Woke early. Then slept.').replace('## Closing', `${ask('who phoned?', 'Bank/q#^b9')}\nMy aunt.\n\n## Closing`));
  });

  test('a piece that was renamed and moved, and a daily note that was renamed', async () => {
    const v = fakeVault(NOTES);
    await graduateOne(v, RIVER, 'The river');
    await v.app.fileManager.renameFile(v.file('Pieces/The river.md'), 'Else/Water.md');
    await v.app.fileManager.renameFile(v.file(DAY), 'Sittings/2026-09-15 river.md');
    await back(v, 'Else/Water.md');
    const now = v.text('Sittings/2026-09-15 river.md');
    expect(now).toContain('> from [[Sittings/2026-09-15 river#^a1]]\n> ![[Sittings/2026-09-15 river#^a1]]\n\nBecause it keeps moving. ^a3');
    expect(Object.values(v.notes()).join()).not.toMatch(/Water|\[\[2026-09-15#/);
  });

  test('a source that was renamed while its question was out', async () => {
    const v = fakeVault(NOTES);
    await graduateOne(v, RIVER, 'The river');
    await v.app.fileManager.renameFile(v.file('Bank/q.md'), 'Bank/old questions.md');
    await back(v, DAY);
    expect(v.text(DAY)).toContain('> [!ask] what are you saving up for?\n> from [[Bank/old questions#^b1]]\n');
    expect(v.text(DAY)).not.toContain('Bank/q#');
  });

  test('links to a paragraph that went back follow it; links to the piece or a heading, and to an id that is nowhere, are left', async () => {
    const v = fakeVault({ ...NOTES, 'Notes/new.md': 'x\n' });
    await graduateOne(v, RIVER, 'The river');
    const links = ['[[The river]]', '![[The river]]', '[[Pieces/The river|that piece]]', '[[The river#why the river?]]', '[r](Pieces/The%20river.md#^a3)', '[[The river#^a4x]]', '| [[The river]] | b |', '`[[The river]]`'];
    await edit(v, 'Notes/new.md', () => links.join('\n'));
    const { more } = await back(v, DAY);
    expect(v.text('Notes/new.md').split('\n')).toEqual([
      ...links.slice(0, 4), '[r](Sittings/2026-09-15.md#^a3)', ...links.slice(5),
    ]);
    expect(more).toEqual(['6 links in “new” name “The river” or a heading in it, not a paragraph that goes back. They are not changed, and will not find it.']);
  });

  test('a heading that was rewritten and a property that was added stay in the piece, and so does the piece', async () => {
    const v = fakeVault(NOTES);
    await graduateOne(v, RIVER, 'The river');
    await edit(v, 'Pieces/The river.md', (t) => t.replace('## why the river?', '## The brown water').replace('title:', 'tags: [water]\ntitle:'));
    const { more, said } = await back(v, DAY);
    expect(v.text(DAY)).toBe(NOTES[DAY] as string);
    expect(v.text('Pieces/The river.md')).toBe('---\ntags: [water]\ntitle: "The river"\ndate: 2026-09-15\n---\n## The brown water\n');
    expect(v.trash).toEqual([]);
    expect(more.join('\n')).toContain('“The river” stays in the vault, with the heading “The brown water” and the property tags.');
    expect(said).toBe('“The river” is back in 2026-09-15. “The river” stays, with the heading “The brown water” and the property tags.');
  });

  test('an answer taken out of the piece: its question goes back open, and the form says so first', async () => {
    const v = fakeVault(NOTES);
    await graduateOne(v, RIVER, 'The river');
    await edit(v, 'Pieces/The river.md', (t) => t.replace(/## why the river\?[\s\S]*(?=## what moves)/, ''));
    const { more } = await back(v, DAY);
    expect(more.join('\n')).toContain('“why the river?” goes back without an answer');
    expect(threads(v)[0]?.asks.map((a) => a.question)).toEqual([RIVER, 'why the river?']);
  });

  test('a place left in the piece goes with it', async () => {
    const v = fakeVault(NOTES);
    await graduateOne(v, RIVER, 'The river');
    await edit(v, 'Pieces/The river.md', (t) => t.replace('title:', 'return-to:\n  - "[[Pieces/The river#^a1|A house]]"\n  - "2026-09-20T10:00:00+00:00"\n  - "waiting"\n  - "the door"\ntitle:'));
    await back(v, DAY);
    expect(v.frontmatter(DAY)['return-to']).toEqual(['[[Sittings/2026-09-15#^a1|A house]]', '2026-09-20T10:00:00+00:00', 'waiting', 'the door']);
    expect(v.trash).toHaveLength(1);
  });

  test('taken back, it can graduate again under another title', async () => {
    const v = fakeVault(NOTES);
    await graduateOne(v, RIVER, 'Wrong');
    await back(v, DAY);
    await graduateOne(v, RIVER, 'Right');
    expect(v.frontmatter('Pieces/Right.md')['title']).toBe('Right');
    await back(v, DAY);
    expect(v.notes()).toEqual(fakeVault(NOTES).notes());
  });
});

describe('it refuses before the first change, and says why', () => {
  const same = async (v: FakeVault, job: () => Promise<unknown>): Promise<string> => {
    const before = v.notes();
    const said = await refusal(job());
    expect(v.notes()).toEqual(before);
    expect(v.trash.length).toBeLessThanOrEqual(1);
    return said;
  };
  test('the piece was deleted by hand', async () => {
    const v = fakeVault(NOTES);
    const piece = await graduateOne(v, RIVER, 'The river');
    await v.app.fileManager.trashFile(piece);
    expect(await same(v, () => back(v, DAY))).toBe('“The river” is not in the vault under its old name. If you deleted it, put it back from the trash first. If you renamed or moved it outside Obsidian, undo that first. Then take it back.');
  });
  test('another note has its name now', async () => {
    const v = fakeVault(NOTES);
    const piece = await graduateOne(v, RIVER, 'The river');
    await v.app.fileManager.trashFile(piece);
    await v.app.vault.create('Pieces/The river.md', '# A song\n\nNot mine.\n');
    expect(await same(v, () => back(v, DAY))).toContain('has none of the block ids');
  });
  test('the words were copied back by hand', async () => {
    const v = fakeVault(NOTES);
    await graduateOne(v, RIVER, 'The river');
    await edit(v, DAY, (t) => `${t}\nA house by the river. ^a1\n`);
    expect(await same(v, () => back(v, DAY))).toContain('^a1 is in “The river” and in 2026-09-15');
  });
  test('properties that cannot be read', async () => {
    const v = fakeVault(NOTES);
    await graduateOne(v, RIVER, 'The river');
    await edit(v, 'Pieces/The river.md', (t) => t.replace('title:', 'title: "x\ntitle:'));
    expect(await same(v, () => back(v, DAY))).toContain('cannot be read');
  });
  test('graduated by an earlier version, and a note that never graduated', async () => {
    const v = fakeVault({ ...NOTES, 'Pieces/old.md': '---\ntitle: old\ndate: 2026-09-10\nanswers:\n  - "[[Bank/q#^b1]]"\n---\n## x\n\nWords. ^o1\n', 'Sittings/2026-09-10.md': '---\ngraduated:\n  - "[[Pieces/old]]"\n---\n## Asked\n' });
    expect(await same(v, () => back(v, 'Pieces/old.md'))).toContain('an earlier version');
    expect(await same(v, () => back(v, 'Sittings/2026-09-10.md'))).toContain('an earlier version');
    expect(await same(v, () => back(v, 'Notes/later.md'))).toContain('Nothing graduated');
  });
});

describe('stopped halfway', () => {
  /** The vault as it is when the app is killed just before the nth write. */
  const stoppedAt = async (notes: Record<string, string>, n: number, job: (v: FakeVault) => Promise<unknown>): Promise<FakeVault | null> => {
    const v = fakeVault(notes);
    let left = n;
    const killed = new Error('killed');
    const guard = <A extends unknown[], R>(write: (...a: A) => Promise<R>) => async (...a: A): Promise<R> => {
      if (left-- <= 0) throw killed;
      return write(...a);
    };
    const { vault, fileManager } = v.app;
    Object.assign(vault, { create: guard(vault.create.bind(vault)), process: guard(vault.process.bind(vault)) });
    Object.assign(fileManager, { trashFile: guard(fileManager.trashFile.bind(fileManager)) });
    await job(v).catch(() => {});
    return left < 0 ? fakeVault(v.notes()) : null;
  };
  const words = ['A house by the river. ^a1', 'Because it keeps moving. ^a3', 'I said yes to the dinner. ^a2'];
  const allThere = (v: FakeVault) => { for (const w of words) expect(Object.values(v.notes()).some((t) => t.includes(w))).toBe(true); };

  test('a graduation: no words are lost at any write, and before the record there is a copy that it leaves alone, and after it the way back', async () => {
    let stops = 0;
    for (let n = 0; ; n++) {
      const v = await stoppedAt(NOTES, n, (w) => graduateOne(w, RIVER, 'The river'));
      if (!v) break;
      stops++;
      allThere(v);
      if (!v.file('Pieces/The river.md')) continue;
      const on = fakeVault(v.notes());
      if (on.text(DAY).includes(words[0]!)) {
        await graduateOne(on, RIVER, 'The river');
        expect(on.text(DAY)).not.toContain(words[0]!);
      }
      if (v.text(DAY).includes(words[0]!)) {
        const before = v.notes();
        expect(await refusal(back(v, 'Pieces/The river.md'))).toContain('If they all stand in the daily note, you can delete “The river” by hand.');
        expect(v.notes()).toEqual(before);
        continue;
      }
      await back(v, 'Pieces/The river.md');
      expect(v.text(DAY)).toBe(NOTES[DAY] as string);
      expect(v.file('Pieces/The river.md')).toBeUndefined();
      expect(v.text('Notes/later.md')).not.toContain('The river');
    }
    expect(stops).toBe(3);
  });

  test('a way back: no words are lost at any write, and taking it back again ends it', async () => {
    const g = fakeVault(NOTES);
    await graduateOne(g, RIVER, 'The river');
    let stops = 0;
    for (let n = 0; ; n++) {
      const v = await stoppedAt(g.notes(), n, (w) => back(w, DAY));
      if (!v) break;
      stops++;
      allThere(v);
      await back(v, DAY);
      expect(v.notes()).toEqual(fakeVault(NOTES).notes());
    }
    expect(stops).toBe(4);
  });

  test('a disk that is full while the piece is made: the message is right, and nothing is deleted', async () => {
    const v = fakeVault(NOTES);
    const create = v.app.vault.create.bind(v.app.vault);
    Object.assign(v.app.vault, { create: async (path: string, text: string) => {
      await create(path, text.slice(0, 40));
      throw new Error('ENOSPC: no space left on device');
    } });
    expect(await refusal(graduateOne(v, RIVER, 'The river'))).toBe('"The river" could not be saved: ENOSPC: no space left on device. Your daily note still has all its words. The "The river" that is there now is an unfinished copy. Delete it before you try again.');
    expect(v.text(DAY)).toBe(NOTES[DAY] as string);
    expect(v.trash).toEqual([]);
    expect(await refusal(graduateOne(v, RIVER, 'The river'))).toContain('An unfinished copy called "The river" is in Pieces');
  });

  test('one note that cannot be saved does not stop the others, and is named', async () => {
    const v = fakeVault({ ...NOTES, 'Notes/z.md': '[[2026-09-15#^a1]]\n' });
    const process = v.app.vault.process.bind(v.app.vault);
    Object.assign(v.app.vault, { process: async (...a: Parameters<typeof process>) => {
      if (a[0].path === 'Notes/later.md') throw new Error('EACCES');
      return process(...a);
    } });
    const thread = threads(v).find((t) => t.asks[0]?.question === RIVER)!;
    const done = await graduate(v.app, v.file(DAY), v.text(DAY), [{ thread, title: 'The river', folder: 'Pieces' }]);
    expect(done.unlinked).toEqual(['later']);
    expect(v.text('Notes/z.md')).toBe('[[Pieces/The river#^a1]]\n');
  });

  test('a piece that a sync writes while it goes back is not deleted', async () => {
    const v = fakeVault(NOTES);
    await graduateOne(v, RIVER, 'The river');
    const process = v.app.vault.process.bind(v.app.vault);
    Object.assign(v.app.vault, { process: async (...a: Parameters<typeof process>) => {
      if (a[0].path === 'Notes/later.md') await process(v.file('Pieces/The river.md'), (t) => `${t}\nFrom the phone.\n`);
      return process(...a);
    } });
    const { said } = await back(v, DAY);
    expect(said).toContain('was written in at that moment, so it is still there');
    expect(v.text('Pieces/The river.md')).toContain('From the phone.');
    expect(v.trash).toEqual([]);
  });
});

/** Without the ids that graduation gave (the ones here are shorter), and with no count of empty lines: one more can stand above a question that touched what is above it. */
const noNewIds = (notes: Record<string, string>) => Object.fromEntries(Object.entries(notes).map(([p, t]) => [p, t.replace(/ \^[a-z0-9]{6}(\r?)$/gm, '$1').replace(/(\r?\n)(?:\r?\n)+/g, '$1')]));

test('random histories: out, renamed, back, in any order, end where they began', async () => {
  const random = mulberry32(Number(process.env['SEED'] ?? 20261223));
  const pick = <T>(all: T[]): T => all[Math.floor(random() * all.length)] as T;
  const PARTS = ['words', '```js\n[[x]]\n> no\n```', '> a quote\n> goes on', '- a\n\t- b', '| a | b |\n|--|--|\n| 1 | 2 |', 'ना 🌊', '  led in', '%% note %%', '$$\nx\n$$', '> [!note] mine\n> yes', 'ends in spaces  '];
  let graduations = 0;
  let unknown = 0;
  for (let run = 0; run < 300; run++) {
    const eol = random() < 0.2 ? '\r\n' : '\n';
    const day = `Sittings/2026-0${1 + (run % 9)}-1${run % 10}.md`;
    const link = () => (random() < 0.5 ? day.slice(0, -3) : day.slice(9, -3));
    const n = 1 + Math.floor(random() * 6);
    const ids: string[] = [];
    let body = random() < 0.5 ? '' : `Before.${pick(['\n', '\n\n'])}## Asked\n\n`;
    // One spelling for each id: more than that is a limit the ledger names.
    const spell = new Map<string, string>();
    const to = (id: string) => `[[${spell.get(id) ?? link()}#^${id}`;
    for (let i = 0; i < n; i++) {
      const parent = ids.length && random() < 0.5 ? pick(ids) : null;
      const question = random() < 0.2 ? 'the same one?' : `question ${i}?`;
      body += `> [!ask] ${question}\n> from ${parent ? `${to(parent)}]]` : `[[Bank/q#^b${pick([1, 2, 3])}]]`}\n${random() < 0.2 ? '> quoted\n' : ''}${pick(['\n', '\n', '\n\n', ''])}`;
      if (random() < 0.85) {
        const id = random() < 0.8 ? `r${i}` : null;
        if (id) spell.set(id, link());
        body += `${random() < 0.1 ? '\n' : ''}Answer ${i}.${ids.length ? ` ${to(pick(ids))}|x]]` : ''}${id ? ` ^${id}` : ''}\n${random() < 0.5 ? `\n${pick(PARTS)}\n` : ''}${pick(['\n', '\n', '', '\n\n'])}`;
        if (id) ids.push(id);
      }
      if (random() < 0.2) body += `## ${pick(['Closing', 'Asked', 'More'])}\n${pick(['', 'text\n', '\n'])}`;
    }
    if (random() < 0.3) body = body.trimEnd();
    const entries = [1, 2, 3].filter(() => random() < 0.6).map((b) => `${pick(['  ', ''])}- ${pick(['"', "'"])}[[Bank/q#^b${b}]]`);
    const front = pick(['', `---\n${pick(['', 'mood: x # why\n', '# c\n'])}${entries.length ? `answers:\n${entries.map((e) => `  ${e.trim()}${e.trim()[2]}`).join('\n')}\n` : ''}${pick(['', 'z: [1, 2]\n'])}---\n`]);
    const notes = {
      [day]: (front + body).replace(/\n/g, eol),
      'Bank/q.md': '- a ^b1\n- b ^b2\n- c ^b3\n',
      'Notes/o.md': ids.map((id) => `x ${to(id)}]] y`).join('\n'),
    };
    const v = fakeVault(notes);
    const out: string[] = [];
    const log: string[] = [];
    let renamed = false;
    try {
      for (let step = 0; step < 8 || out.length; step++) {
        const roots = threads(v, day);
        const act = random();
        if (step < 8 && act < 0.45 && roots.length) {
          const some = roots.filter(() => random() < 0.5).slice(0, 2);
          const choices = (some.length ? some : [pick(roots)]).map((thread, i) => ({ thread, title: `P${run}-${step}-${i}`, folder: 'Pieces', headings: thread.asks.map(() => pick(['', 'Chosen'])) }));
          const { pieces } = await graduate(v.app, v.file(day), v.text(day), choices);
          log.push(`out ${pieces.map((p) => p.basename)}`);
          out.push(...pieces.map((p) => p.path));
          graduations += pieces.length;
        } else if (step < 8 && act < 0.55 && out.length) {
          const i = Math.floor(random() * out.length);
          const now = `Else/R${run}-${step}.md`;
          await v.app.fileManager.renameFile(v.file(out[i]!), now);
          log.push(`renamed ${out[i]} ${now}`);
          out[i] = now;
          renamed = true;
        } else if (out.length) {
          const [piece] = out.splice(Math.floor(random() * out.length), 1);
          log.push(`back ${piece}`);
          // Its source is answered by another Ask here, so it got no id, and is not taken back.
          if (!/ \^\w+\r?$/m.test(v.text(piece!))) {
            expect(await refusal(back(v, day, piece))).toContain('could carry a block id');
            unknown++;
            continue;
          }
          const before = v.notes();
          const no = await back(v, random() < 0.5 ? piece! : day, piece).then(() => null, (e: Error) => e.message);
          if (no === null) continue;
          // The same question twice in one piece, and an answer without an id under each: nothing says which is which.
          const heads = v.text(piece!).match(/^## .*/gm) ?? [];
          expect([no.includes('It is not certain'), new Set(heads).size < heads.length, v.notes()]).toEqual([true, true, before]);
          unknown++;
        }
      }
      if (!('graduated-asks' in v.frontmatter(day))) expect(noNewIds(v.notes())).toEqual(noNewIds(fakeVault(notes).notes()));
    } catch (e) {
      console.log(run, { renamed }, log, JSON.stringify(notes[day]), JSON.stringify(v.text(day)));
      throw e;
    }
  }
  expect(graduations).toBeGreaterThan(400);
  expect(unknown).toBeLessThan(graduations / 4);
}, 60_000);

test('in a daily note with nothing out, it says so and names no piece', async () => {
  const v = fakeVault({ [DAY]: DAY });
  await expect(graduatesOf(v.app, v.app.vault.getFileByPath(DAY)!)).rejects.toThrow('Nothing graduated from or to this note');
});

describe('asked first, and done as agreed', () => {
  /** `leaving` happens in the last moment before the act. */
  const interviewIn = (v: FakeVault, leaving: () => Promise<unknown> = async () => {}) => {
    const surface: InterviewSurface = { placeCursor: () => true, notice: () => {}, settle: async () => {}, leave: async () => { await leaving(); } };
    return new Interview({ app: v.app, settings: DEFAULT_SETTINGS, model: {} } as unknown as InterviewHost, surface);
  };
  const PIECE = 'Pieces/The river.md';

  test('no: nothing changes', async () => {
    const v = fakeVault(NOTES);
    await graduateOne(v, RIVER, 'The river');
    await edit(v, PIECE, (t) => t.replace('A house', 'A small house'));
    const before = v.notes();
    const interview = interviewIn(v);
    const [one] = await interview.graduatesOf(v.file(PIECE));
    expect(await interview.takeBack(one!, async ({ more }) => {
      expect(more).toHaveLength(1);
      return false;
    })).toBeNull();
    expect(v.notes()).toEqual(before);
  });

  test('the piece is written in after the answer: they are asked about that too, and it goes back', async () => {
    const v = fakeVault(NOTES);
    await graduateOne(v, RIVER, 'The river');
    let once = false;
    const interview = interviewIn(v, async () => {
      if (!once) await edit(v, PIECE, (t) => t.replace('A house', 'A small house'));
      once = true;
    });
    const [one] = await interview.graduatesOf(v.file(PIECE));
    let asked = 0;
    await interview.takeBack(one!, async () => ++asked > 0);
    // Before it there was nothing to ask. The second look, at the same words, does not ask again.
    expect(asked).toBe(1);
    expect(v.text(DAY)).toBe(NOTES[DAY]!.replace('A house', 'A small house'));
  });

  test('what they agreed to is not asked twice, when the piece changed in a way that makes no difference to it', async () => {
    const v = fakeVault(NOTES);
    await graduateOne(v, RIVER, 'The river');
    await edit(v, PIECE, (t) => t.replace('A house', 'A small house'));
    let once = false;
    const interview = interviewIn(v, async () => {
      if (!once) await edit(v, PIECE, (t) => `${t}\n`);
      once = true;
    });
    const [one] = await interview.graduatesOf(v.file(PIECE));
    let asked = 0;
    await interview.takeBack(one!, async () => ++asked > 0);
    expect(asked).toBe(1);
    expect(v.text(DAY)).toContain('A small house');
    expect(v.trash).toEqual([PIECE]);
  });

  test('a piece that never stops changing: it gives up and has changed nothing', async () => {
    const v = fakeVault(NOTES);
    await graduateOne(v, RIVER, 'The river');
    const interview = interviewIn(v, () => edit(v, PIECE, (t) => `${t}x`));
    const [one] = await interview.graduatesOf(v.file(PIECE));
    const daily = v.text(DAY);
    await expect(interview.takeBack(one!, async () => true)).rejects.toThrow('is being written by another program, so nothing was taken back');
    expect(v.text(DAY)).toBe(daily);
  });
});

describe('another program in the same moment', () => {
  const PIECE = 'Pieces/The river.md';
  /** Once the note at `path` was written, `then` happens. */
  const after = (v: FakeVault, path: string, then: (text: string) => Promise<unknown>) => {
    const process = v.app.vault.process.bind(v.app.vault);
    let once = false;
    Object.assign(v.app.vault, { process: async (...a: Parameters<typeof process>) => {
      const old = v.text(a[0].path);
      const text = await process(...a);
      if (a[0].path === path && !once) {
        once = true;
        await then(old);
      }
      return text;
    } });
  };

  test('it puts the old daily note back: the words are written again before the piece goes', async () => {
    const v = fakeVault(NOTES);
    await graduateOne(v, RIVER, 'The river');
    after(v, DAY, (old) => v.app.vault.process(v.file(DAY), () => old));
    await back(v, PIECE);
    expect(v.text(DAY)).toBe(NOTES[DAY]!);
    expect(v.trash).toEqual([PIECE]);
  });

  test('a link that cannot be changed keeps its piece, and once more ends it', async () => {
    const v = fakeVault(NOTES);
    await graduateOne(v, RIVER, 'The river');
    await edit(v, 'Notes/later.md', (t) => `${t}[[The river#^a1]]\n`);
    const { process } = v.app.vault;
    Object.assign(v.app.vault, { process: async (...a: Parameters<typeof process>) => {
      if (a[0].path === 'Notes/later.md') throw new Error('EACCES');
      return process.apply(v.app.vault, a);
    } });
    expect((await back(v, PIECE)).said).toContain('The links to it in “later” could not be saved, so “The river” is still there.');
    expect(v.trash).toEqual([]);
    Object.assign(v.app.vault, { process });
    await back(v, PIECE);
    expect(v.trash).toEqual([PIECE]);
    expect(v.text('Notes/later.md')).toContain('[[Sittings/2026-09-15#^a1');
  });

  test('it puts the old daily note back again and again: it never says that nothing was changed', async () => {
    const v = fakeVault(NOTES);
    await graduateOne(v, RIVER, 'The river');
    const old = v.text(DAY);
    const process = v.app.vault.process.bind(v.app.vault);
    // Once in full; then with one of the words in it, which is refused for another reason.
    for (const put of [old, `${old}\nA house by the river. ^a1\n`]) {
      Object.assign(v.app.vault, { process: async (...a: Parameters<typeof process>) => {
        const text = await process(...a);
        if (a[0].path === DAY) await process(a[0], () => put);
        return text;
      } });
      await process(v.file(DAY), () => old);
      const said = await refusal(back(v, PIECE));
      expect(said).toContain('it is not certain that they all stand there. “The river” is still there too');
      expect(said).not.toContain('nothing was');
      expect(v.trash).toEqual([]);
    }
  });
});
