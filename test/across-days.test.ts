// A thread across days: which answers are in it, in which order, and what is said of those that are gone. Opened from any of
// its questions it is the same one, and nothing is written.

import { describe, expect, test } from 'bun:test';
import { acrossDays, lineOf } from '../src/across-days';
import type { AcrossDays, ThreadEntry } from '../src/across-days';
import { Interview } from '../src/interview';
import type { InterviewSurface } from '../src/interview';
import { DEFAULT_SETTINGS } from '../src/settings';
import { blocksOf, paragraphTexts } from '../src/refs';
import { threadsOf } from '../src/threads';
import { fakeVault, mulberry32 } from './fake-vault';

const BANK = '---\nkind: bank\n---\n\n- which chair is nearest? ^b1\n- who phoned last? ^b2\n- where do you stop today? #role/bookmark ^b3\n';
const ask = (q: string, from: string, answer = '', more = ''): string => `> [!ask] ${q}\n> from [[${from}]]\n${more}\n${answer}${answer ? '\n\n' : ''}`;
const CHAIR = 'which chair is nearest?';
const D = { a: 'Sittings/2024-03-01', b: 'Sittings/2024-09-10', c: 'Sittings/2025-03-01', d: 'Sittings/2026-01-02' };
const FOLDERS = { sittingsFolder: 'Sittings', bankFolder: 'Bank' };

function setUp(notes: Record<string, string>) {
  const v = fakeVault({ 'Bank/lab.md': BANK, ...Object.fromEntries(Object.entries(notes).map(([p, t]) => [p.endsWith('.md') ? p : `${p}.md`, t])) });
  const from = (path: string, words: string): Promise<AcrossDays | null> => {
    const document = v.text(`${path}.md`);
    return acrossDays(v.app, FOLDERS, { file: v.file(`${path}.md`), document, line: document.split('\n').findIndex((l) => l.includes(words)) });
  };
  return { v, from };
}
const said = (e: ThreadEntry): string => e.shown.map((s) => s.text).join(' / ');
const lines = (t: AcrossDays | null): string[] => (t?.entries ?? []).map((e) => `${e.day} ${said(e)}`);

/** The question in March, one that grew from it in September, one from that in the next March, and the first again. */
const YEARS = {
  [D.a]: ask(CHAIR, 'Bank/lab#^b1', 'The green one. ^aaa111\n\nIt has a short leg. ^aaa222') + ask('who phoned last?', 'Bank/lab#^b2', 'My sister.'),
  [D.b]: ask('who cut the leg?', `${D.a}#^aaa222`, 'My uncle did. ^bbb111'),
  [D.c]: ask('what else did he cut?', `${D.b}#^bbb111`, 'The table.'),
  [D.d]: ask(CHAIR, 'Bank/lab#^b1', 'The blue one, and I never finished this.'),
};
const ALL = ['2024-03-01 The green one. / It has a short leg.', '2024-09-10 My uncle did.', '2025-03-01 The table.', '2026-01-02 The blue one, and I never finished this.'];

describe('what is in it', () => {
  test.each([[D.a, 'green one'], [D.a, CHAIR], [D.b, 'My uncle'], [D.c, 'The table'], [D.d, 'The blue'], ['Bank/lab', CHAIR]])('from %s, “%s”, it is the same thread', async (path, words) => {
    const { v, from } = setUp(YEARS);
    const t = await from(path, words);
    expect(lines(t)).toEqual(ALL);
    expect(t?.title).toBe(CHAIR);
    expect(t?.entries.map((e) => e.grewFrom)).toEqual([null, '2024-03-01', '2024-09-10', null]);
    expect(t?.entries.filter((e) => e.isHere).map((e) => e.day)).toEqual(path === 'Bank/lab' ? [] : [path.slice(-10)]);
    expect(v.writes).toEqual([]);
  });

  test('questions that only read alike are not', async () => {
    const { from } = setUp({ ...YEARS, 'Bank/other.md': BANK, 'Sittings/2025-05-05': ask(CHAIR, 'Bank/other#^b1', 'Another bank.') });
    expect(lines(await from(D.a, 'green one'))).toEqual(ALL);
  });

  test('the last question of the day does not tie the days together, and what grew from its answer is there', async () => {
    const { from } = setUp({
      [D.a]: ask('where do you stop today?', 'Bank/lab#^b3', 'At the river. ^aaa111'), [D.b]: ask('where do you stop today?', 'Bank/lab#^b3', 'At the door.'),
      [D.c]: ask('which river?', `${D.a}#^aaa111`, 'The Mula.'),
    });
    expect(lines(await from(D.c, 'Mula'))).toEqual(['2024-03-01 At the river.', '2025-03-01 The Mula.']);
  });

  test('a paragraph without an id is known by its words', async () => {
    const { v, from } = setUp({ 'Notes/old.md': 'A walk by the wall.\n\nMore.', [D.a]: '', [D.b]: '' });
    const { virtualId } = await import('../src/refs');
    const id = virtualId('A walk by the wall.');
    v.app.vault.process(v.file(`${D.a}.md`), () => ask('which wall?', `Notes/old#^${id}`, 'The north one.'));
    await v.app.vault.process(v.file(`${D.b}.md`), () => ask('who walked?', `Notes/old#^${id}`, 'I did.'));
    for (const [path, words] of [[D.a, 'north'], ['Notes/old', 'A walk']] as const) {
      const t = await from(path, words);
      expect(lines(t)).toEqual(['2024-03-01 The north one.', '2024-09-10 I did.']);
      expect(t?.beginning).toMatchObject({ shown: [{ is: 'words', text: 'A walk by the wall.' }], name: 'old', isGone: false });
    }
  });

  test('two questions about a note as a whole are one only when they say the same', async () => {
    const { from } = setUp({ 'Notes/old.md': 'x', [D.a]: ask('why?', 'Notes/old', 'One.'), [D.b]: ask('why?', 'Notes/old', 'Two.'), [D.c]: ask('when?', 'Notes/old', 'Three.') });
    expect(lines(await from(D.a, 'One'))).toEqual(['2024-03-01 One.', '2024-09-10 Two.']);
  });

  test('its part of one day is the Thread of that note', async () => {
    const note = ask(CHAIR, 'Bank/lab#^b1', 'The green one. ^aaa111') + ask('who cut it?', `${D.a}#^aaa111`, 'My uncle. ^aaa222') + ask('who phoned last?', 'Bank/lab#^b2', 'My sister.') + ask('which uncle?', `${D.a}#^aaa222`, 'The tall one.');
    const { from } = setUp({ [D.a]: note });
    const [thread] = threadsOf(note, () => true);
    expect((await from(D.a, 'My uncle'))?.entries.map((e) => e.question)).toEqual(thread?.asks.map((a) => a.question) ?? []);
  });
});

describe('what is gone, moved or hidden', () => {
  test('a deleted note in the middle: its copy stands in its place, and what grew from it stays', async () => {
    const fold = `>\n> > [!quote]- What you wrote in [[${D.b}#^bbb111|2024-09-10]]\n> > The red one.\n> >\n> > It creaks.\n`;
    const { from } = setUp({ [D.a]: ask(CHAIR, 'Bank/lab#^b1', 'The green one.'), [D.c]: ask('why red?', `${D.b}#^bbb111`, 'For its paint.'), [D.d]: ask(CHAIR, 'Bank/lab#^b1', 'The blue one.', fold) });
    for (const [path, words] of [[D.a, 'green'], [D.c, 'paint'], [D.d, 'blue']] as const) {
      const t = await from(path, words);
      expect(lines(t)).toEqual(['2024-03-01 The green one.', '2024-09-10 The red one. / It creaks.', '2025-03-01 For its paint.', '2026-01-02 The blue one.']);
      expect(t?.entries.map((e) => e.isCopy)).toEqual([false, true, false, false]);
    }
  });

  test('an old answer that was changed, and has another id, is not shown a second time as a copy', async () => {
    const fold = `>\n> > [!quote]- What you wrote in [[${D.a}#^gone11|2024-03-01]]\n> > The green one.\n`;
    const { from } = setUp({ [D.a]: ask(CHAIR, 'Bank/lab#^b1', 'The green one, with arms.'), [D.d]: ask(CHAIR, 'Bank/lab#^b1', 'The blue one.', fold) });
    expect(lines(await from(D.d, 'blue'))).toEqual(['2024-03-01 The green one, with arms.', '2026-01-02 The blue one.']);
  });

  test('a source that is gone: the words that were pasted, and it says so', async () => {
    const { from } = setUp({ [D.a]: ask('which wall?', 'Notes/lost#^zzz999', 'North.', '>\n> > A walk by the wall.\n'), [D.b]: ask('who walked?', 'Notes/lost#^zzz999', 'I did.') });
    const t = await from(D.b, 'I did');
    expect(lines(t)).toHaveLength(2);
    expect(t?.beginning).toMatchObject({ shown: [{ text: 'A walk by the wall.' }], name: 'lost', file: null, isGone: true });
  });

  test('comments are not shown, also over an empty line, and signs in a block of code are no comment', async () => {
    const { from } = setUp({ [D.a]: ask(CHAIR, 'Bank/lab#^b1', 'One %%secret\n\nmore secret%% two.\n\n<!-- secret\n\nsecret -->\n\n```\n%%\nshown\n```\n\nEnd `%%` of `%%` it.\n\n%%\nsecret\n\nsecret') });
    expect((await from(D.a, 'One'))?.entries[0]?.shown).toEqual([{ is: 'words', text: 'One  two.' }, { is: 'code', text: '%%\nshown' }, { is: 'words', text: 'End `` it.' }]);
  });

  test.each([
    ['a list', '- one %%secret%%\n- %%secret%%\n- three'], ['a quote', '> one %%secret%%\n> two'], ['a block in a list', '- one\n  %%\n  secret\n  %%\n- three'], ['two lines', 'One %%secret\nmore secret%% two.'],
    ['a block that is not closed', 'One.\n\n<!-- secret\n\nsecret'],
  ])('nor those in %s', async (_, answer) => {
    const { from } = setUp({ [D.a]: ask(CHAIR, 'Bank/lab#^b1', answer) });
    const [entry] = (await from(D.a, CHAIR))?.entries ?? [];
    expect(entry?.shown.length).toBeGreaterThan(0);
    expect(entry && said(entry)).not.toContain('secret');
  });

  test('an answer in a note that is left out of the search is counted, and what grew from it is not told', async () => {
    const { v, from } = setUp(YEARS);
    Object.assign(v.app.metadataCache, { isUserIgnored: (path: string) => path === `${D.b}.md` });
    const t = await from(D.a, 'green one');
    expect(lines(t)).toEqual([ALL[0], ALL[3]] as string[]);
    expect(t?.leftOut).toBe(1);
    // Whoever stands in it reads it.
    expect(lines(await from(D.b, 'My uncle'))).toEqual(ALL);
  });

  test('a copy that a sync made says only what is different', async () => {
    const { from } = setUp({ ...YEARS, [`${D.a} (conflict 2026-12-23)`]: YEARS[D.a] ?? '', [`${D.b} (conflict 2026-12-23)`]: (YEARS[D.b] ?? '').replace('My uncle did.', 'My aunt did.') });
    expect(lines(await from(D.a, 'green one'))).toEqual([ALL[0], ALL[1], '2024-09-10 My aunt did.', ALL[2], ALL[3]] as string[]);
  });

  test('a template asks nobody', async () => {
    const { from } = setUp({ ...YEARS, 'Templates/day.md': ask(CHAIR, 'Bank/lab#^b1', 'Words of a template.') });
    expect(lines(await from(D.a, 'green one'))).toEqual(ALL);
  });

  test('a piece took the words: they are read there, on the day they were written', async () => {
    const { v, from } = setUp({ ...YEARS, 'Pieces/x.md': 'x' });
    const surface: InterviewSurface = { placeCursor: () => true, notice: () => {}, settle: async () => {}, leave: async () => {} };
    const i = new Interview({ app: v.app, settings: { ...DEFAULT_SETTINGS }, model: { available: false } } as never, surface);
    const daily = v.file(`${D.b}.md`);
    const text = v.text(daily.path);
    const [thread] = threadsOf(text, () => false);
    if (!thread) throw new Error('no thread');
    await i.graduate(daily, text, [{ thread, title: 'The leg', folder: 'Pieces' }]);
    expect(v.text(daily.path)).not.toContain('My uncle');
    for (const [path, words] of [[D.a, 'short leg'], [D.c, 'The table'], ['Pieces/The leg', 'My uncle']] as const) {
      const t = await from(path, words);
      expect(lines(t)).toEqual(ALL);
      expect(t?.entries[1]).toMatchObject({ name: 'The leg', isLost: false, isHere: path === 'Pieces/The leg' });
    }
  });
});

test('a piece that was merged back into its daily note: the page does not wait for itself', async () => {
  const { v, from } = setUp({ ...YEARS, 'Pieces/x.md': 'x' });
  const surface: InterviewSurface = { placeCursor: () => true, notice: () => {}, settle: async () => {}, leave: async () => {} };
  const i = new Interview({ app: v.app, settings: { ...DEFAULT_SETTINGS }, model: { available: false } } as never, surface);
  const daily = v.file(`${D.b}.md`);
  const text = v.text(daily.path);
  const [thread] = threadsOf(text, () => false);
  if (!thread) throw new Error('no thread');
  await i.graduate(daily, text, [{ thread, title: 'The leg', folder: 'Pieces' }]);
  // Obsidian's own merge: the words go to the end of the daily note, and every link to the piece leads there.
  const words = v.text('Pieces/The leg.md').replace(/^---[\s\S]*?\n---\n/, '');
  await v.app.vault.process(daily, (now) => `${now.replaceAll('Pieces/The leg', D.b)}\n${words}`);
  for (const [path, at] of [[D.b, 'My uncle'], [D.a, 'short leg']] as const) {
    const t = await Promise.race([from(path, at), new Promise<'waits'>((resolve) => { setTimeout(resolve, 400, 'waits'); })]);
    expect(t).not.toBe('waits');
    if (t !== 'waits') expect(lines(t)).toContain('2024-09-10 My uncle did.');
  }
});

test('nothing of it is told where there is no question', async () => {
  const { from } = setUp({ ...YEARS, 'Notes/x.md': 'Only words.' });
  expect(await from('Notes/x', 'Only')).toBeNull();
});

test('the line of an entry is found again in a note that was changed', () => {
  const text = `new\n\n${YEARS[D.a] ?? ''}`;
  expect(lineOf(text, { question: CHAIR, sourceRef: 'Bank/lab#^b1', nth: 0 })).toBe(2);
  expect(lineOf('# A\n\n## who cut it?\n', { question: 'who cut it?', sourceRef: 'x', nth: 0 })).toBe(2);
  expect(lineOf('nothing', { question: 'who cut it?', sourceRef: 'x', nth: 0 })).toBeNull();
});

test('of random vaults, as a slow reading of every note has it', async () => {
  let threads = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const random = mulberry32(seed);
    const pick = (n: number): number => Math.floor(random() * n);
    const notes: Record<string, string[]> = {};
    /** Every question there is: its note, its words, its source, the id of its answer. */
    const all: { path: string; source: string; id: string }[] = [];
    for (let n = 0; n < 24; n++) {
      const path = `Sittings/2025-${String(1 + (n % 12)).padStart(2, '0')}-${String(1 + pick(28)).padStart(2, '0')}`;
      const from = all[pick(all.length)];
      const id = `r${String(n).padStart(5, '0')}`;
      const source = from && random() < 0.6 ? (random() < 0.15 ? `${from.path}#^gone${pick(3)}x` : `${from.path}#^${from.id}`) : random() < 0.6 ? `Bank/lab#^b${1 + pick(2)}` : `Notes/lost#^l${pick(3)}aaa`;
      all.push({ path, source, id });
      (notes[path] ??= []).push(ask(`question ${pick(4)}?`, source, `Words ${n}. ^${id}`));
    }
    const { from } = setUp(Object.fromEntries(Object.entries(notes).map(([p, t]) => [p, t.join('')])));
    // Slow and sure: join any two that have the same source, or where one is the source of the other, until nothing changes.
    const group = all.map((_, i) => i);
    for (let isDone = false; !isDone;) {
      isDone = true;
      all.forEach((a, i) => all.forEach((b, j) => {
        if (group[i] === group[j] || !(a.source === b.source || a.source === `${b.path}#^${b.id}`)) return;
        const [to, gone] = [Math.min(group[i] ?? 0, group[j] ?? 0), Math.max(group[i] ?? 0, group[j] ?? 0)];
        group.forEach((g, k) => { if (g === gone) group[k] = to; });
        isDone = false;
      }));
    }
    for (const at of [pick(24), pick(24)]) {
      const t = await from(all[at]?.path ?? '', `Words ${at}.`);
      const expected = all.flatMap((_, k) => (group[k] === group[at] ? [`Words ${k}.`] : []));
      expect((t?.entries ?? []).map(said).sort()).toEqual(expected.sort());
      const days = (t?.entries ?? []).map((e) => e.day);
      expect(days).toEqual([...days].sort());
      threads++;
    }
  }
  expect(threads).toBe(120);
});

/** What an answer can look like. SECRET is never shown, and every paragraph has words of its own. */
const SHAPES: Record<string, (n: number) => string> = {
  'under a small heading': (n) => `Words ${n} first.\n\n### On ${n}\nWords ${n} second.`,
  'under code': (n) => `Words ${n} first.\n\n\`\`\`\nlet x = ${n}\n\`\`\`\nWords ${n} second.`,
  'under a table': (n) => `Words ${n} first.\n\n| a | b |\n|---|---|\n| ${n} | d |\nWords ${n} second.`,
  'an item with two paragraphs': (n) => `Words ${n} first.\n\n- Item ${n} one.\n\n  Its second part ${n}.\n- Item ${n} two.`,
  'a comment between back ticks': (n) => `The key \` of ${n} is broken.\n\n%%SECRET ${n}%%\n\nI typed \`x\` all day ${n}.`,
};
type Extra = 'an id in code' | 'a piece' | 'a note that is left out';

/** One vault: every question is about a line of the bank, or about a paragraph that the plugin itself finds in an older answer. */
async function world(seed: number, shapes: string[], extras: Extra[]) {
  const random = mulberry32(seed);
  const pick = (n: number): number => Math.floor(random() * n);
  const { v, from } = setUp({ 'Pieces/x.md': 'x' });
  const all: { path: string; key: string; up: number | null; source: string; isOut: boolean }[] = [];
  Object.assign(v.app.metadataCache, { isUserIgnored: (path: string) => all.some((a) => a.isOut && a.path === path) });
  const i = new Interview({ app: v.app, settings: { ...DEFAULT_SETTINGS }, model: { available: false } } as never, { placeCursor: () => true, notice: () => {}, settle: async () => {}, leave: async () => {} });
  for (let n = 0; n < 9; n++) {
    const path = `Sittings/2025-0${n + 1}-10.md`;
    const up = n > 0 && random() < 0.75 ? pick(n) : null;
    let source = `Bank/lab#^b${1 + pick(2)}`;
    if (up !== null) {
      const old = v.file(all[up]?.path ?? '');
      const own = (await paragraphTexts(v.app, old)).filter((b) => b.line > 4 && !b.text.includes('SECRET'));
      source = `${old.path.replace('.md', '')}#^${own[pick(own.length)]?.id ?? ''}`;
    }
    const shape = shapes[pick(shapes.length)];
    // With an id, so that code in the answer below it can quote it.
    const isQuoted = extras.includes('an id in code');
    const words = isQuoted ? `Words ${n} first. ^q${n}aaaa` : shape ? SHAPES[shape]?.(n) ?? '' : `Words ${n} first.\n\nWords ${n} second.`;
    await v.app.vault.create(path, `Rain.\n\n${ask(`question ${n}?`, source, words)}${isQuoted ? ask(`other ${n}?`, `Bank/lab#^z${n}`, `\`\`\`\nWords ${n} first. ^q${n}aaaa\n\`\`\``) : ''}`);
    all.push({ path, key: `question ${n}?`, up, source, isOut: extras.includes('a note that is left out') && random() < 0.3 });
  }
  if (extras.includes('a piece')) {
    for (const [n, { path }] of all.entries()) {
      if (random() > 0.4) continue;
      const text = v.text(path);
      const [thread] = threadsOf(text, () => false);
      if (thread) await i.graduate(v.file(path), text, [{ thread, title: `Piece ${n}`, folder: 'Pieces' }]);
    }
  }
  /** Slow and sure: from one to all that it touches, and through none that is left out. */
  const expected = (at: number): string[] => {
    const found = new Set([at]);
    const isOthers = (n: number): boolean => all[n]?.isOut === true && n !== at;
    for (let size = 0; size !== found.size;) {
      size = found.size;
      all.forEach((a, x) => all.forEach((b, y) => {
        if ((a.up === y || a.source === b.source) && ((found.has(x) && !isOthers(x)) || (found.has(y) && !isOthers(y)))) { found.add(x); found.add(y); }
      }));
    }
    return [...found].filter((n) => !isOthers(n)).map((n) => all[n]?.key ?? '').sort();
  };
  return { v, from, all, expected };
}

test.each<[string, string[], Extra[]]>([
  ...Object.keys(SHAPES).map((s): [string, string[], Extra[]] => [s, [s], []]),
  ['an id in code', [], ['an id in code']], ['a piece', [], ['a piece']], ['a note that is left out', [], ['a note that is left out']],
  ['all of them', Object.keys(SHAPES), ['a piece', 'a note that is left out']],
])('random vaults with %s: every question asked of a paragraph is in the thread of its answer', async (_, shapes, extras) => {
  // To take words out to a piece waits for Obsidian each time.
  for (let seed = 1; seed <= (extras.includes('a piece') ? 2 : 8); seed++) {
    const { v, all, expected } = await world(seed, shapes, extras);
    const before = v.notes();
    for (const at of [0, 4, 8]) {
      const own = all[at];
      if (!own) continue;
      // Its words can have left with a piece: then it is read there.
      const path = Object.entries(v.notes()).find(([p, t]) => (p === own.path || p.startsWith('Pieces/')) && t.split('\n').some((l) => /^(?:> \[!ask\]|##) /.test(l) && l.includes(own.key)))?.[0] ?? '';
      const document = v.text(path);
      const t = await acrossDays(v.app, FOLDERS, { file: v.file(path), document, line: document.split('\n').findIndex((l) => /^(?:> \[!ask\]|##) /.test(l) && l.includes(own.key)) });
      expect((t?.entries ?? []).map((e) => e.question).sort()).toEqual(expected(at));
      expect(JSON.stringify([t?.beginning, t?.entries.map((e) => e.shown)])).not.toContain('SECRET');
      // What stands in a note that is left out is not shown as the beginning either.
      const shown = t?.beginning?.shown.map((s) => s.text).join(' ') ?? '';
      if (shown) expect(all.some((a, n) => a.isOut && n !== at && (shown.includes(`Words ${n} `) || shown.includes(`Item ${n} `) || shown.includes(`part ${n}.`)))).toBe(false);
    }
    expect(v.notes()).toEqual(before);
  }
});

describe('the id of a paragraph', () => {
  test('is the same for a question that is asked and for the thread, in random notes', async () => {
    for (let seed = 1; seed <= 40; seed++) {
      const random = mulberry32(seed);
      const names = Object.keys(SHAPES);
      const body = Array.from({ length: 4 }, (_, n) => SHAPES[names[Math.floor(random() * names.length)] ?? '']?.(n) ?? '').join('\n\n');
      const note = ask(CHAIR, 'Bank/lab#^b1', body);
      const { v } = setUp({ [D.a]: note });
      const asked = (await paragraphTexts(v.app, v.file(`${D.a}.md`))).filter((b) => b.line > 2);
      expect(asked.length).toBeGreaterThan(5);
      const cache = v.app.metadataCache.getFileCache(v.file(`${D.a}.md`));
      expect(cache && blocksOf(cache, note).filter((b) => b.line > 2)).toEqual(asked);
      // Each is asked about on another day, and the answer is found from there.
      const some = asked[Math.floor(random() * asked.length)];
      const { from } = setUp({ [D.a]: note, [D.b]: ask('and then?', `${D.a}#^${some?.id ?? ''}`, 'Later.') });
      expect((await from(D.b, 'Later'))?.entries.map((e) => e.day)).toEqual(['2024-03-01', '2024-09-10']);
    }
  });

  test('stands while words above it are typed that are not saved', async () => {
    const { v } = setUp({ [D.a]: ask(CHAIR, 'Bank/lab#^b1', '### On it\nThe green one.') });
    const id = (await paragraphTexts(v.app, v.file(`${D.a}.md`))).find((b) => b.text === 'The green one.')?.id ?? '';
    await v.app.vault.create(`${D.b}.md`, ask('and then?', `${D.a}#^${id}`, 'Later.'));
    const document = `One.\n\nTwo.\n\n${v.text(`${D.a}.md`)}`;
    const t = await acrossDays(v.app, FOLDERS, { file: v.file(`${D.a}.md`), document, line: document.split('\n').indexOf('The green one.') });
    expect(t?.entries.map((e) => e.day)).toEqual(['2024-03-01', '2024-09-10']);
  });

  test('is one in capitals and in small letters, and a link can name its heading too', async () => {
    const { from } = setUp({ [D.a]: ask(CHAIR, 'Bank/lab#^b1', 'The green one. ^MyChair'), [D.b]: ask('and then?', `${D.a}#^mychair`, 'Later.'), [D.c]: ask('and now?', `${D.a}#Asked#^MyChair`, 'Now.') });
    for (const [path, words] of [[D.a, 'green'], [D.b, 'Later'], [D.c, 'Now']] as const) expect((await from(path, words))?.entries).toHaveLength(3);
  });
});

test.each(['---\nsource: https://example.org\n---\nTheir words of now. ^ccc111', '---\ntags: [clippings]\n---\nTheir words of now. ^ccc111'])('what it began with is not shown from a note of somebody else', async (note) => {
  const { from } = setUp({ 'Notes/clip.md': note, [D.a]: ask('why?', 'Notes/clip#^ccc111', 'So.', '>\n> > What I quoted.\n') });
  expect((await from(D.a, 'So.'))?.beginning).toMatchObject({ name: 'clip', isHidden: true, isGone: false, shown: [{ text: 'What I quoted.' }] });
});

test('nor the note that a kept question came from, when that is left out of the search', async () => {
  const { v, from } = setUp({ 'Bank/Custom.md': '---\nkind: bank\n---\n- Why did I stop drawing? (from [[Hidden/old]]) ^kw-1w6m23c\n', 'Hidden/old.md': 'Hidden words. Why did I stop drawing? More.', [D.a]: ask('Why did I stop drawing?', 'Bank/Custom#^kw-1w6m23c', 'No time.') });
  Object.assign(v.app.metadataCache, { isUserIgnored: (path: string) => path.startsWith('Hidden/') });
  expect((await from(D.a, 'No time'))?.beginning).toMatchObject({ name: 'old', isHidden: true, shown: [] });
});

test('words that were typed in the question itself are its answer', async () => {
  const { from } = setUp({ [D.a]: `> [!ask] ${CHAIR}\n> from [[Bank/lab#^b1]]\n> I typed it here.\n` });
  expect(lines(await from(D.a, CHAIR))).toEqual(['2024-03-01 I typed it here.']);
});

test('a note that another program renamed: its answer is there, and is not said to be gone', async () => {
  const fold = `>\n> > [!quote]- What you wrote in [[${D.a}#^aaa111|2024-03-01]]\n> > The green one.\n`;
  const { from } = setUp({ 'Sittings/2024-03-01 rain': ask(CHAIR, 'Bank/lab#^b1', 'The green one. ^aaa111'), [D.d]: ask(CHAIR, 'Bank/lab#^b1', 'The blue one.', fold) });
  expect((await from(D.d, 'blue'))?.entries.map((e) => [e.name, e.isCopy])).toEqual([['2024-03-01 rain', false], ['2026-01-02', false]]);
});

test('while Obsidian reads the notes the page waits, and says how far it is', async () => {
  const { v } = setUp({ ...YEARS, 'Sittings/2025-05-05': `---\ntags: [clippings]\n---\n${ask(CHAIR, 'Bank/lab#^b1', 'SECRET')}` });
  const { metadataCache } = v.app;
  const read = metadataCache.getFileCache.bind(metadataCache);
  let isRead = false;
  metadataCache.getFileCache = (f) => (isRead || f.path.startsWith('Bank/') ? read(f) : null);
  const heard: string[] = [];
  const document = v.text(`${D.a}.md`);
  const t = await acrossDays(v.app, FOLDERS, { file: v.file(`${D.a}.md`), document, line: 0 }, undefined, (n, of) => { heard.push(`${n} of ${of}`); isRead = heard.length === 2; });
  expect(heard).toEqual(['1 of 6', '1 of 6']);
  expect(lines(t)).toEqual(ALL);
  expect(t).toMatchObject({ leftOut: 1, unread: 0 });
});
