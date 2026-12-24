import { afterAll, beforeAll, expect, test } from 'bun:test';
import { appendAsk, parseAsks } from '../src/asks';
import { graduate } from '../src/graduation';
import { rewriteLinks } from '../src/link-text';
import { graduatesOf, planTakeBack, takeBack } from '../src/take-back';
import { threadsOf } from '../src/threads';
import { fakeVault } from './fake-vault';
import type { FakeVault } from './fake-vault';

// What stands in an answer must not decide where the answer ends: code in a
// list, a quote at its edge, an id on a line of its own.

const { setTimeout: later } = globalThis;
beforeAll(() => { globalThis.setTimeout = ((job: () => void) => later(job, 0)) as unknown as typeof setTimeout; });
afterAll(() => { globalThis.setTimeout = later; });

const F = '```';
const DAY = 'Sittings/2026-05-04.md';
const P = 'Pieces/The river.md';
const ask = (q: string, from: string, answer: string) => `> [!ask] ${q}\n> from [[${from}]]\n\n${answer}\n\n`;
const day = (extra = '', rest = '') => `${ask('First?', 'Bank/q#^k1', `One. ^aa1${extra && `\n\n${extra}`}`)}${ask('Second?', 'Sittings/2026-05-04#^aa1', 'Two. ^bb1')}${ask('Third?', 'Bank/q#^k3', 'Three.')}## Notes\n\nEnd.\n${rest}`;

const out = (v: FakeVault) => {
  const threads = threadsOf(v.text(DAY), (path) => v.app.metadataCache.getFirstLinkpathDest(path, DAY)?.path === DAY);
  return graduate(v.app, v.file(DAY), v.text(DAY), [{ thread: threads[0]!, title: 'The river', folder: 'Pieces' }]);
};
const back = async (v: FakeVault, from = P) => {
  const plan = await planTakeBack(v.app, (await graduatesOf(v.app, v.file(from)))[0]!);
  return { more: plan.more.join('\n'), ...(await takeBack(v.app, plan)) };
};
const edit = (v: FakeVault, path: string, change: (t: string) => string) => v.app.vault.process(v.file(path), change);
const why = (job: Promise<unknown>) => job.then(() => 'it was not refused', (e: Error) => e.message);

const CODE: [string, string][] = [
  ['in a list', `- step\n- ${F}js\n  code()\n  ${F}\n- done`],
  ['in a numbered list', `1. ${F}\n   code()\n   ${F}`],
  ['on one line', `${F}code()${F}`],
  ['in a quote that ends first', `> ${F}\n> code()\n\nafter`],
  ['with a comment in it', `${F}sh\n# not a heading\n\nrun\n${F}`],
  ['a comment of Obsidian with a heading in it', '%%\n# not a heading\n\nhidden\n%%'],
];

test.each(CODE)('code %s: out and back is as it was, and nothing is said to be written', async (_, code) => {
  const v = fakeVault({ [DAY]: day(code) });
  await out(v);
  expect((await back(v)).more).toBe('');
  expect(v.text(DAY)).toBe(day(code));
});

test.each(CODE)('code %s: a section of the owner stays in the piece', async (_, code) => {
  const v = fakeVault({ [DAY]: day(code) });
  await out(v);
  await edit(v, P, (t) => `${t}\n## Mine\n\nMy own words.\n`);
  await back(v);
  expect(v.text(DAY)).toBe(day(code));
  expect(v.text(P)).toContain('## Mine\n\nMy own words.\n');
});

test.each(['Title\n---\n\nunder it', ' ## set in\n\nunder it', '##\n\nunder it'])('a heading of another form in an answer goes along: %j', async (heading) => {
  const v = fakeVault({ [DAY]: day(heading) });
  await out(v);
  expect((await back(v)).more).toBe('');
  expect(v.text(DAY)).toBe(day(heading));
});

test('a question that stands in code that was opened since is not found by guessing', async () => {
  for (const [from, to] of [['One. ^aa1', `One. ^aa1\n\n${F}`], ['## Second?', `${F}\n## Second?`]] as const) {
    const v = fakeVault({ [DAY]: day() });
    await out(v);
    await edit(v, P, (t) => `${t.replace(from, to)}\n## Mine\n\nMine.\n`);
    const notes = v.notes();
    expect(await why(back(v))).toContain('“## Second?”');
    expect(v.notes()).toEqual(notes);
  }
});

test('a line written into code in a list opens a new block that takes in the next heading: it refuses', async () => {
  const v = fakeVault({ [DAY]: day(CODE[0]![1]) });
  await out(v);
  await edit(v, P, (t) => t.replace('  code()', '\nLater.\n\n  code()'));
  expect(await why(back(v))).toContain('“## Second?”');
});

test('a question that was put in a comment, with its answer below it: it refuses', async () => {
  const v = fakeVault({ [DAY]: day() });
  await out(v);
  await edit(v, P, (t) => t.replace('## Second?', '%%\n## Second?\n%%'));
  expect(await why(back(v))).toContain('“## Second?” is read as a part of');
});

test('two answers run together into one paragraph: nothing says where one ends', async () => {
  const v = fakeVault({ [DAY]: day() });
  await out(v);
  await edit(v, P, (t) => t.replace('One. ^aa1\n\n## Second?\n\n', 'One. ^aa1\n'));
  expect(await why(back(v))).toContain('It is not certain which words in “The river” answer “First?” and “Second?”');
});

test('an answer that opens code and does not close it cannot stand above another question', async () => {
  const v = fakeVault({ [DAY]: day(`${F}\ncode()`) });
  const notes = v.notes();
  expect(await why(out(v))).toContain('“First?” begins a code block');
  expect(v.notes()).toEqual(notes);
});

test('when Obsidian reads other headings in the piece, nothing is touched', async () => {
  const v = fakeVault({ [DAY]: day() });
  await out(v);
  const { getFileCache } = v.app.metadataCache;
  v.app.metadataCache.getFileCache = (f) => {
    const cache = getFileCache.call(v.app.metadataCache, f);
    return f.path === P && cache ? { ...cache, headings: cache.headings?.slice(1) } : cache;
  };
  const notes = v.notes();
  expect(await why(back(v))).toContain('“## First?”');
  expect(v.notes()).toEqual(notes);
});

test('a line of code that begins with # does not end an answer, nor the section the questions are in', () => {
  const text = `## Asked\n\n${ask('First?', 'Bank/q#^k1', `${F}sh\n# not a heading\nrun\n${F}\n\nafter`)}## Notes\n`;
  expect(parseAsks(text)[0]?.answer).toEqual({ start: 4, end: 12 });
  expect(appendAsk(text, 'New?', 'Bank/q#^k2').text).toContain('after\n\n> [!ask] New?');
  // One that is never closed is one that is being typed.
  expect(parseAsks(text.replace(`run\n${F}`, 'run'))[0]?.answer.end).toBe(6);
});

test('a link after code in a list is a link', () => {
  const seen: boolean[] = [];
  rewriteLinks(`- ${F}\n  [[a]]\n  ${F}\n\n[[b]] ${F}[[c]]${F}\n${F}x${F}\n[[d]]\n`, ({ code }) => { seen.push(code); return null; });
  expect(seen).toEqual([true, false, true, false]);
});

// ---------------------------------------------------------------------------

test('a quote written at an edge of an answer does not run into the question', async () => {
  const tight = (answer: string) => `> [!ask] First?\n> from [[Bank/q#^k1]]\n${answer}\n> [!ask] Third?\n> from [[Bank/q#^k3]]\n\nThree.\n`;
  for (const change of [(t: string) => `${t.trimEnd()}\n\n> quoted\n`, (t: string) => t.replace('One.', '> quoted\n\nOne.')]) {
    const v = fakeVault({ [DAY]: tight('One. ^aa1') });
    await out(v);
    await edit(v, P, change);
    await back(v);
    expect(v.text(DAY)).toContain('\n\n> quoted\n\n');
    expect(parseAsks(v.text(DAY)).map((a) => a.question)).toEqual(['First?', 'Third?']);
  }
});

test('HTML written at the end of an answer does not run into the heading below it', async () => {
  const v = fakeVault({ [DAY]: '> [!ask] First?\n> from [[Bank/q#^k1]]\n\nOne. ^aa1\n## Notes\n' });
  await out(v);
  await edit(v, P, (t) => `${t.trimEnd()}\n\n<div>x</div>\n`);
  await back(v);
  expect(v.text(DAY)).toContain('<div>x</div>\n\n## Notes\n');
});

test('a quote in the daily note does not run into a question that comes back under it', async () => {
  const v = fakeVault({ [DAY]: `Words.\n\n${ask('First?', 'Bank/q#^k1', 'One. ^aa1')}## Notes\n` });
  await out(v);
  await edit(v, DAY, (t) => t.replace('\n## Notes\n', '\n> quoted\n## Notes\n'));
  await back(v);
  expect(v.text(DAY)).toContain('> quoted\n\n> [!ask] First?');
});

test('quotes that touched before touch after', async () => {
  for (const text of [`Words.\n> quoted\n${ask('First?', 'Bank/q#^k1', 'One. ^aa1')}## Notes\n`, '> [!ask] First?\n> from [[Bank/q#^k1]]\n\nOne.\n\n> quoted\n> [!ask] Third?\n> from [[Bank/q#^k3]]\n\nThree.\n']) {
    const v = fakeVault({ [DAY]: text });
    await out(v);
    await back(v);
    expect(v.text(DAY).replace(/ \^[a-z0-9]{6}$/gm, '')).toBe(text);
  }
});

// ---------------------------------------------------------------------------

const TABLE = '| a | b |\n|---|---|\n| c | d |';

test('an id on a line of its own is the id of what stands above it: links follow, out and back', async () => {
  for (const block of [TABLE, '> quoted', '- a\n- b']) {
    const v = fakeVault({ [DAY]: day(`${block}\n\n^own1`), 'Notes/a.md': 'See [[2026-05-04#^own1]] and [[2026-05-04#^aa1]].\n' });
    await out(v);
    expect(v.text('Notes/a.md')).toBe('See [[Pieces/The river#^own1]] and [[Pieces/The river#^aa1]].\n');
    await back(v);
    expect(v.text('Notes/a.md')).toBe('See [[2026-05-04#^own1]] and [[2026-05-04#^aa1]].\n');
    expect(v.text(DAY)).toBe(day(`${block}\n\n^own1`));
  }
});

test('an id that a link gave to a table since is nobody\'s writing, and the link follows', async () => {
  const v = fakeVault({ [DAY]: day(TABLE) });
  await out(v);
  await edit(v, P, (t) => t.replace(TABLE, `${TABLE}\n\n^own1`));
  await v.app.vault.create('Notes/a.md', 'See [[The river#^own1]].\n');
  expect((await back(v)).more).toBe('');
  expect(v.text('Notes/a.md')).toBe('See [[Sittings/2026-05-04#^own1]].\n');
});

test('a link to an id that the piece does not have is counted, for it will find nothing', async () => {
  const v = fakeVault({ [DAY]: day() });
  await out(v);
  await v.app.vault.create('Notes/a.md', 'See [[The river#^gone]].\n');
  expect((await back(v)).more).toContain('1 link in “a”');
});

test('a link to a paragraph that stays in the piece is right as it is, and is not counted', async () => {
  const v = fakeVault({ [DAY]: day() });
  await out(v);
  await edit(v, P, (t) => `${t}\n## Mine\n\nMine. ^mine1\n`);
  await v.app.vault.create('Notes/a.md', 'See [[The river#^mine1]].\n');
  expect((await back(v)).more).not.toContain('link');
  expect(v.text('Notes/a.md')).toBe('See [[The river#^mine1]].\n');
});

test('a heading of the owner above code that took in the question: it refuses', async () => {
  const v = fakeVault({ [DAY]: day() });
  await out(v);
  await edit(v, P, (t) => t.replace('## First?', `## Mine\n\n${F}\n## First?`).replace('## Second?', `${F}\n\n## Second?`));
  expect(await why(back(v))).toContain('“## First?” is read as a part of');
});
