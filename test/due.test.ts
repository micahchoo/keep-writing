// A question that comes back on its day: once, in a daily note, and never after it was closed.

import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test';
import { parseAsks, standingAsks, withDue } from '../src/asks';
import { dueIn, dueOn } from '../src/due';
import { Interview } from '../src/interview';
import type { InterviewSurface } from '../src/interview';
import { openIn } from '../src/left-open';
import { DEFAULT_SETTINGS } from '../src/settings';
import { threadsOf } from '../src/threads';
import { fakeVault } from './fake-vault';

const BANK = '---\nkind: bank\n---\n\n- which chair is nearest? ^b1\n- who phoned last? ^b2\n- what was cold? ^b3\n';
const ask = (q: string, id: string, more = '', answer = ''): string => `> [!ask] ${q}\n> from [[Bank/lab#^${id}]]${more}\n\n${answer}\n`;
const CHAIR = 'which chair is nearest?';
const note = (n: string): string => `Sittings/${n}.md`;
const folders = { sittingsFolder: 'Sittings', bankFolder: 'Bank' };

// Later than every day in these notes.
beforeEach(() => { setSystemTime(new Date(2027, 5, 1, 12)); });
afterEach(() => { setSystemTime(); });

function setUp(notes: Record<string, string>) {
  const v = fakeVault({ 'Bank/lab.md': BANK, ...notes });
  const said: string[] = [];
  const placed: string[] = [];
  const surface: InterviewSurface = { placeCursor: (f) => { placed.push(f.path); return true; }, notice: (m) => { said.push(m); }, settle: async () => {}, leave: async () => {} };
  const i = new Interview({ app: v.app, settings: { ...DEFAULT_SETTINGS, ...folders, writingFolders: ['Sittings', 'Pieces'], bankWeights: {} }, model: { available: false } } as never, surface);
  const due = (today: string) => dueOn(v.app, folders, today);
  return { v, i, said, placed, due };
}

describe('when it is due', () => {
  const asked = `## Asked\n\n${ask(CHAIR, 'b1', '\n> due: 2026-12-10')}`;
  const on = async (today: string, notes: Record<string, string> = {}) => {
    const d = await setUp({ [note('2026-12-01')]: asked, ...notes }).due(today);
    return `${d.back.map((b) => `${b.due} ${b.question}`).join()}|${[...d.keys].join()}`;
  };
  const KEY = 'Bank/lab.md#^b1';
  test('it waits until its day, comes on it, and also after an absence', async () => {
    expect(await on('2026-12-09')).toBe(`|${KEY}`);
    expect(await on('2026-12-10')).toBe(`2026-12-10 ${CHAIR}|${KEY}`);
    expect(await on('2027-02-01')).toBe(`2026-12-10 ${CHAIR}|${KEY}`);
  });
  const over: [string, Record<string, string>][] = [
    ['answered in its own note', { [note('2026-12-01')]: `${asked}The green one.\n` }],
    ['let go', { [note('2026-12-01')]: asked.replace('> due', '> let go: 2026-12-02\n> due') }],
    ['answered in a later note', { [note('2026-12-05')]: `## Asked\n\n${ask(CHAIR, 'b1', '', 'The green one.')}` }],
    ['answered where the bank line has other words now', { [note('2026-12-05')]: `## Asked\n\n${ask('which chair is near?', 'b1', '', 'The green one.')}` }],
    ['named by an answers link', { [note('2026-12-05')]: '---\nanswers:\n  - "[[Bank/lab#^b1]]"\n---\nWords.\n' }],
    ['asked again on its day, and left', { [note('2026-12-10')]: `## Asked\n\n${ask(CHAIR, 'b1', '\n> due: 2026-12-10')}` }],
    ['asked again after it by hand', { [note('2026-12-12')]: `## Asked\n\n${ask(CHAIR, 'b1')}` }],
    ['a day that is no later than its note', { [note('2026-12-01')]: asked.replace('12-10', '12-01') }],
    ['a template', { [note('2026-12-01')]: 'x\n', 'Sittings/Templates/day.md': asked }],
  ];
  test.each(over)('never: %s', async (_, notes) => { expect(await on('2026-12-20', notes)).toBe('|'); });
  test('asked again before its day and left open, it still comes; a new day takes the place of the old one', async () => {
    expect(await on('2026-12-10', { [note('2026-12-05')]: `## Asked\n\n${ask(CHAIR, 'b1')}` })).toBe(`2026-12-10 ${CHAIR}|${KEY}`);
    const again = { [note('2026-12-10')]: `## Asked\n\n${ask(CHAIR, 'b1', '\n> due: 2026-12-24')}` };
    expect(await on('2026-12-20', again)).toBe(`|${KEY}`);
    expect(await on('2026-12-24', again)).toBe(`2026-12-24 ${CHAIR}|${KEY}`);
  });
  test('answered before it was asked with a day: that answer does not close it', async () => {
    expect(await on('2026-12-10', { [note('2025-01-01')]: `## Asked\n\n${ask(CHAIR, 'b1', '', 'The red one.')}` })).toStartWith('2026-12-10');
  });
  test('the order of the notes in the vault says nothing', async () => {
    const { v } = setUp({ [note('2026-12-01')]: asked, [note('2026-12-05')]: `## Asked\n\n${ask('who phoned last?', 'b2', '\n> due: 2026-12-08')}` });
    const days = [['2026-12-01', asked], ['2026-12-05', '']].map(([day = '', t = '']) => ({ file: v.file(note(day)), day, facts: { asks: standingAsks(t).map((a) => ({ key: KEY, question: a.question, sourceRef: a.sourceRef, about: '', state: a.state, due: a.due })), closes: [] } }));
    expect(dueIn(days, '2026-12-10').back).toEqual(dueIn(days.reverse(), '2026-12-10').back);
    expect(openIn(days.map((d) => ({ ...d }))).length).toBe(1);
  });
});

describe('a new daily note', () => {
  test('opens with it, in place of a question by chance; the old note keeps its bytes', async () => {
    const old = `## Asked\n\n${ask(CHAIR, 'b1', '\n> due: 2026-12-10')}`;
    const { v, i, said } = setUp({ [note('2026-12-01')]: old, [note('2026-12-10')]: '## Asked\n' });
    expect(await i.seed(v.file(note('2026-12-10')))).toBe(true);
    expect(v.text(note('2026-12-10'))).toBe(`## Asked\n\n> [!ask] ${CHAIR}\n> from [[Bank/lab#^b1]]\n> due: 2026-12-10\n\n`);
    expect(v.text(note('2026-12-01'))).toBe(old);
    expect(said).toEqual(['The question in 2026-12-10 is one you wanted back.']);
  });

  test('after a month away one comes a day, the latest day first, and each once', async () => {
    const { v, i } = setUp({ [note('2026-12-01')]: `## Asked\n\n${ask(CHAIR, 'b1', '\n> due: 2026-12-10')}\n${ask('who phoned last?', 'b2', '\n> due: 2026-12-12')}` });
    const came: string[] = [];
    for (const day of ['2027-01-10', '2027-01-11', '2027-01-12', '2027-01-13']) {
      await v.app.vault.create(note(day), '## Asked\n');
      await i.seed(v.file(note(day)));
      came.push(parseAsks(v.text(note(day))).map((a) => a.question).join());
    }
    expect(came.slice(0, 2)).toEqual(['who phoned last?', CHAIR]);
    for (const day of ['2027-01-12', '2027-01-13']) expect(v.text(note(day))).not.toContain('due:');
  });

  test('a day that is spent on one thing is not taken by it; the next note has it', async () => {
    const { v, i } = setUp({
      [note('2026-12-01')]: `## Asked\n\n${ask(CHAIR, 'b1', '\n> due: 2026-12-10')}`,
      'Pieces/river.md': 'The river rose twice that year, and nobody had moved the boats up to the road in time.\n',
      [note('2026-12-10')]: '---\nabout: "[[Pieces/river]]"\n---\n## Asked\n',
      [note('2026-12-11')]: '## Asked\n',
    });
    await i.seed(v.file(note('2026-12-10')));
    expect(v.text(note('2026-12-10'))).not.toContain(CHAIR);
    expect((await i.draw(v.file(note('2026-12-10')))).back).toBeNull();
    await i.seed(v.file(note('2026-12-11')));
    expect(v.text(note('2026-12-11'))).toContain(CHAIR);
  });

  test('one that waits is not asked by chance before its day', async () => {
    for (let n = 0; n < 40; n++) {
      const { v, i } = setUp({ [note('2026-12-01')]: `## Asked\n\n${ask(CHAIR, 'b1', '\n> due: 2027-01-10')}`, [note('2026-12-10')]: '## Asked\n' });
      await i.seed(v.file(note('2026-12-10')));
      expect(v.text(note('2026-12-10'))).not.toContain(CHAIR);
    }
  });

  test('a question about their own words comes with those words, and with the answer from before', async () => {
    const { v, i } = setUp({
      'Pieces/river.md': 'The river rose twice that year. ^r1\n',
      [note('2026-11-01')]: '---\nanswers:\n  - "[[Pieces/river#^r1]]"\n---\n## Asked\n\n> [!ask] who saw it?\n> from [[Pieces/river#^r1]]\n> > The river rose twice that year.\n\nMy aunt. ^aaa111\n',
      [note('2026-12-01')]: '## Asked\n\n> [!ask] who saw it?\n> from [[Pieces/river#^r1]]\n> due: 2026-12-10\n> > The river rose twice that year.\n>\n> > [!quote]- What you wrote in [[Sittings/2026-11-01#^aaa111|2026-11-01]]\n> > My aunt.\n\n',
      [note('2026-12-10')]: '## Asked\n',
    });
    await i.seed(v.file(note('2026-12-10')));
    expect(v.text(note('2026-12-10'))).toBe(v.text(note('2026-12-01')));
  });
});

describe('which notes are read for it', () => {
  const READS = async (notes: Record<string, string>) => {
    const { v, due } = setUp(notes);
    const read: string[] = [];
    const { cachedRead } = v.app.vault;
    v.app.vault.cachedRead = (f) => { read.push(f.path); return cachedRead.call(v.app.vault, f); };
    const { back } = await due('2026-12-10');
    return { read: read.filter((p) => p.startsWith('Sittings/')), back };
  };
  test('none in a vault with no day in it', async () => {
    expect((await READS({ [note('2026-12-01')]: `## Asked\n\n${ask(CHAIR, 'b1')}`, [note('2026-12-02')]: 'Rain.\n' })).read).toEqual([]);
  });
  test('the one with a day, and those that name the same question', async () => {
    const { read, back } = await READS({
      [note('2026-12-01')]: `## Asked\n\n${ask(CHAIR, 'b1', '\n> due: 2026-12-10')}`,
      [note('2026-12-02')]: `## Asked\n\n${ask('who phoned last?', 'b2', '', 'Nobody.')}`,
      [note('2026-12-03')]: `## Asked\n\n${ask(CHAIR, 'b1', '', 'The red one.')}`,
    });
    expect(read).toEqual([note('2026-12-01'), note('2026-12-03')]);
    expect(back).toEqual([]);
  });
});

describe('answered, and asked again with a day, in one note', () => {
  const day = '\n> due: 2026-12-10';
  test('it comes back', async () => {
    const { due } = setUp({ [note('2026-12-01')]: `---\nanswers:\n  - "[[Bank/lab#^b1]]"\n---\n## Asked\n\n${ask(CHAIR, 'b1', '', 'The red one. ^aaa111')}\n${ask(CHAIR, 'b1', day)}` });
    expect((await due('2026-12-10')).back).toHaveLength(1);
  });
  test('answered before it and after it, it does not', async () => {
    const { due } = setUp({ [note('2026-12-01')]: `## Asked\n\n${ask(CHAIR, 'b1', '', 'The red one.')}\n${ask(CHAIR, 'b1', day)}\n${ask(CHAIR, 'b1', '', 'The green one.')}` });
    expect((await due('2026-12-10')).back).toHaveLength(0);
  });
  test('the other way about it does not', async () => {
    const { due } = setUp({ [note('2026-12-01')]: `## Asked\n\n${ask(CHAIR, 'b1', day)}\n${ask(CHAIR, 'b1', '', 'The red one.')}` });
    expect((await due('2026-12-10')).back).toHaveLength(0);
  });
});

describe('a note made ahead', () => {
  test('takes no question before its day', async () => {
    setSystemTime(new Date(2026, 11, 5, 12));
    const { v, i } = setUp({ [note('2026-12-01')]: `## Asked\n\n${ask(CHAIR, 'b1', '\n> due: 2026-12-10')}`, [note('2026-12-14')]: '## Asked\n' });
    await i.seed(v.file(note('2026-12-14')));
    expect(v.text(note('2026-12-14'))).not.toContain(CHAIR);
  });
});

describe('the draw', () => {
  test('has it as a row of its own among the three, and a pick asks it', async () => {
    const { v, i, placed } = setUp({ [note('2026-12-01')]: `## Asked\n\n${ask(CHAIR, 'b1', '\n> due: 2026-12-10')}`, [note('2026-12-10')]: '## Asked\n' });
    const { back, drawn } = await i.draw(v.file(note('2026-12-10')));
    expect(back?.question).toBe(CHAIR);
    expect(drawn.length).toBeLessThanOrEqual(2);
    expect(drawn.map((d) => d.source.text)).not.toContain(CHAIR);
    if (!back) throw new Error('no row');
    expect(await i.askBack(v.file(note('2026-12-10')), back)).toBeNull();
    expect(placed).toEqual([note('2026-12-10')]);
    // The note was opened with it meanwhile: the cursor goes there, and it is not asked twice.
    expect((await i.askBack(v.file(note('2026-12-10')), back))?.question).toBe(CHAIR);
    expect(parseAsks(v.text(note('2026-12-10')))).toHaveLength(1);
  });
});

describe('setting a day', () => {
  const NOTE = `Rain.\n\n## Asked\n\n${ask(CHAIR, 'b1', '\n> > words')}\n${ask('who phoned last?', 'b2', '', 'My sister.')}`;
  const at = (v: ReturnType<typeof setUp>['v'], words: string) => ({ file: v.file(note('2026-12-01')), document: v.text(note('2026-12-01')), line: v.text(note('2026-12-01')).split('\n').findIndex((l) => l.includes(words)) });

  test('one line under the source; another day changes it; none takes it out, to the byte', async () => {
    const { v, i, said } = setUp({ [note('2026-12-01')]: NOTE });
    await i.setDay(i.openAt(at(v, CHAIR)), '2027-01-10');
    expect(v.text(note('2026-12-01'))).toBe(NOTE.replace('#^b1]]', '#^b1]]\n> due: 2027-01-10'));
    expect(said).toEqual(['It comes back on Sunday, 10 January 2027, or with a later daily note, if nothing is written under it by then.']);
    await i.setDay(i.openAt(at(v, CHAIR)), '2027-02-01');
    expect(v.text(note('2026-12-01')).match(/due: .*/g)).toEqual(['due: 2027-02-01']);
    await i.setDay(i.openAt(at(v, CHAIR)), null);
    expect(v.text(note('2026-12-01'))).toBe(NOTE);
  });

  test('the same question twice: the one at the cursor gets the day, and there is one day in the note', async () => {
    const two = `## Asked\n\n${ask(CHAIR, 'b1')}\n${ask(CHAIR, 'b1')}`;
    const { v, i } = setUp({ [note('2026-12-01')]: two });
    const file = v.file(note('2026-12-01'));
    const now = () => v.text(note('2026-12-01'));
    const set = (line: number, day: string | null) => i.setDay(i.openAt({ file, document: now(), line }), day);
    await set(2, '2027-07-10');
    expect(now()).toBe(two.replace('#^b1]]', '#^b1]]\n> due: 2027-07-10'));
    await set(now().split('\n').findLastIndex((l) => l.includes(CHAIR)), '2027-08-01');
    expect(now().match(/due: .*/g)).toEqual(['due: 2027-08-01']);
    expect(now().indexOf('due:')).toBeGreaterThan(now().lastIndexOf(CHAIR));
    await set(2, null);
    expect(now()).toBe(two);
  });

  test('taken away here, while another note has a day for it: that is said', async () => {
    const { v, i, said } = setUp({ [note('2026-12-01')]: `## Asked\n\n${ask(CHAIR, 'b1', '\n> due: 2027-07-01')}`, [note('2026-12-03')]: `## Asked\n\n${ask(CHAIR, 'b1', '\n> due: 2027-07-10')}` });
    await i.setDay(i.openAt({ file: v.file(note('2026-12-03')), document: v.text(note('2026-12-03')), line: 2 }), null);
    expect(said).toEqual(['The day is gone from this question. The same question in 2026-12-01 still has one.']);
  });

  test('refused where there is no open question, with the reason', () => {
    const { v, i } = setUp({ [note('2026-12-01')]: NOTE, 'Notes/x.md': NOTE });
    expect(() => i.openAt(at(v, 'My sister'))).toThrow('There are words under this question now');
    expect(() => i.openAt(at(v, 'Rain'))).toThrow('Put the cursor on a question');
    expect(() => i.openAt({ ...at(v, CHAIR), file: v.file('Notes/x.md') })).toThrow('Open the daily note');
    expect([CHAIR, 'words', 'My sister', 'Rain'].map((w) => i.hasOpenAt(at(v, w)))).toEqual([true, true, false, false]);
  });

  test('with other line endings, and twice in a question by hand', () => {
    const crlf = NOTE.replace(/\n/g, '\r\n');
    const [first] = parseAsks(crlf);
    if (!first) throw new Error('no ask');
    const set = withDue(crlf, first, '2027-01-10');
    expect(set).toBe(crlf.replace('#^b1]]', '#^b1]]\r\n> due: 2027-01-10'));
    const twice = set.replace('> > words', '> > words\r\n> due: 2027-03-03');
    const [both] = parseAsks(twice);
    expect(both && withDue(twice, both, null)).toBe(crlf);
  });

  test('a new question for another day goes to the bank and into the note, and the cursor stays', async () => {
    const { v, i, said, placed } = setUp({ [note('2026-12-01')]: '## Asked\n' });
    await i.askOwn(v.file(note('2026-12-01')), 'did the roof hold?', '2027-01-10');
    expect(v.text(note('2026-12-01'))).toContain('> [!ask] did the roof hold?\n> from [[Bank/Custom#^');
    expect(v.text(note('2026-12-01'))).toContain('\n> due: 2027-01-10\n');
    expect(placed).toEqual([]);
    expect(said.join()).toStartWith('Your question is in 2026-12-01. It comes back on Sunday, 10 January 2027');
    await v.app.vault.create(note('2027-01-10'), '## Asked\n');
    await i.seed(v.file(note('2027-01-10')));
    expect(v.text(note('2027-01-10'))).toContain('did the roof hold?');
  });
});

test('a thread that graduates leaves a question behind that waits for its day', () => {
  const text = `## Asked\n\n${ask(CHAIR, 'b1', '', 'The green one. ^aaa111')}\n> [!ask] who sat in it?\n> from [[Sittings/2026-12-01#^aaa111]]\n> due: 2027-01-10\n\n\n> [!ask] why green?\n> from [[Sittings/2026-12-01#^aaa111]]\n`;
  expect(threadsOf(text, (p) => p === 'Sittings/2026-12-01').map((t) => t.asks.map((a) => a.question))).toEqual([[CHAIR, 'why green?']]);
});
