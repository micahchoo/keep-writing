// The questions left open. What is open is decided by the notes alone; the list of real Obsidian is held against a
// vault with its own truth in ledgers/fifty/keep-writing/replay/0.13.0/truth.mjs.

import { describe, expect, test } from 'bun:test';
import moment from 'moment';
import type { App, TFile } from 'obsidian';
import { parseAsks, standingAsks, withLetGo, withoutLetGo } from '../src/asks';
import { dayOfNote, isCopyName, isNewDay } from '../src/daily';
import { LeftOpen, openIn } from '../src/left-open';
import type { Day, LeftAsk } from '../src/left-open';
import { holdsWords } from '../src/left-open-modal';
import { answerCursor } from '../src/place';
import { fakeVault, mulberry32 } from './fake-vault';

const ask = (q: string, id = 'q1', more = ''): string => `> [!ask] ${q}\n> from [[Bank/own#^${id}]]${more}`;
const states = (text: string): string[] => standingAsks(text).map((a) => a.state);

describe('how a question stands in its note', () => {
  const under: [string, string, string][] = [
    ['nothing', '', 'open'],
    ['blank lines', '\n\n  \n', 'open'],
    ['a sentence', '\n\nIt rained.', 'written'],
    ['a sentence with no blank line before it', '\nIt rained.', 'written'],
    ['a finished answer', '\n\nIt rained. ^abc123', 'written'],
    ['a picture', '\n\n![[photo.png]]', 'written'],
    ['words under a smaller heading', '\n\n### Noon\n\nIt rained.', 'written'],
    ['a smaller heading alone', '\n\n### Noon\n', 'open'],
    ['words under the next heading of the same level', '\n\n## Next\n\nIt rained.', 'open'],
    ['a bullet alone', '\n\n- ', 'open'],
    ['a box alone', '\n\n- [ ] ', 'open'],
    ['a bullet with a word', '\n\n- rain', 'written'],
    ['a comment', '\n\n%% later %%', 'open'],
    ['a comment of some lines', '\n\n%%\nlater\n%%', 'open'],
    ['a rule', '\n\n---', 'open'],
    ['an id alone', '\n\n^abc123', 'open'],
    ['code', '\n\n```\nx = 1\n```', 'written'],
    ['one word in Hindi', '\n\nबारिश', 'written'],
    ['a number', '\n\n7', 'written'],
    ['words typed in the callout', '\n> It rained.', 'written'],
    ['the pasted source', '\n> > The river rose.\n> > Twice.', 'open'],
    ['the embed of an older version', '\n> ![[Pieces/River#^abc123]]', 'open'],
    ['the day it was due, from an older version', '\n> due: 2026-01-01', 'open'],
    ['let go', '\n> let go: 2026-03-01', 'let go'],
    ['a year with a full stop', '\n\n1987.', 'written'],
    ['an empty numbered item', '\n\n1. ', 'open'],
    ['three empty numbered items', '\n\n1.\n2.\n3.', 'open'],
    ['a number that no list begins with', '\n\n7)', 'written'],
    ['words with dashes right below them', '\n\nMy mother.\n---', 'written'],
    ['words behind the source', ' It rained.', 'written'],
    ['the clause of an old version behind the source', ' about [[Topics/rain]]', 'open'],
    ['another question', `\n\n${ask('And?', 'q2')}`, 'open'],
  ];
  for (const [name, text, is] of under) test(`${name}: ${is}`, () => { expect(states(`## Asked\n\n${ask('What?')}${text}`)[0]).toBe(is); });

  test('a question under a small heading: words under the next small one are its answer, and those under a large one are not', () => {
    const text = (rest: string): string => `### Morning\n\n${ask('And?', 'q2')}\n\nYes.\n\n### Noon\n\n${ask('What?')}\n\n${rest}`;
    expect(states(text('### What I think\n\nIt rained.\n'))).toEqual(['written', 'written']);
    expect(states(text('### What I think\n\n## Evening\n\nIt rained.\n'))).toEqual(['written', 'open']);
    expect(states(text(`### Later\n\n${ask('Who?', 'q3')}\n\nShe.\n`))).toEqual(['written', 'open', 'written']);
  });

  test('what Obsidian does not show as a question is none', () => {
    for (const text of [`\`\`\`\n${ask('What?')}\n\`\`\``, `%%\n${ask('What?')}\n%%`, `> Someone said:\n${ask('What?')}`, '> [!ask] Typed by a person?', `---\nx: |\n  ${ask('What?').replace('\n', '\n  ')}\n---\n`]) expect(states(text)).toEqual([]);
  });

  test('with Windows line endings it is the same', () => {
    expect(states(`${ask('What?')}\n\nRain.\n\n${ask('And?', 'q2')}\n`.replace(/\n/g, '\r\n'))).toEqual(['written', 'open']);
  });
});

describe('letting go', () => {
  test('one line under the source; put back, the note has the same bytes', () => {
    for (const eol of ['\n', '\r\n']) {
      for (const more of ['', '\n> > The river rose.', '\n> due: 2026-01-01']) {
        for (const end of ['', '\n', '\n\n## Next\n']) {
          const text = `Early.\n\n${ask('What?', 'q1', more)}${end}`.replace(/\n/g, eol);
          const [open] = standingAsks(text);
          if (!open) throw new Error('none');
          const gone = withLetGo(text, open, '2026-03-01');
          expect(gone.split(/\r?\n/).filter((l) => l === '> let go: 2026-03-01')).toHaveLength(1);
          if (eol === '\r\n') expect(gone.replace(/\r\n/g, '')).not.toContain('\n');
          const [let_] = standingAsks(gone);
          expect(let_).toMatchObject({ state: 'let go', question: 'What?', sourceRef: open.sourceRef, pasted: open.pasted });
          if (let_) expect(withoutLetGo(gone, let_)).toBe(text);
        }
      }
    }
  });

  test('a question let go and answered after all is read like any other', () => {
    const [a] = parseAsks(`${ask('What?', 'q1', '\n> let go: 2026-03-01')}\n\nIt rained.\n`);
    expect(a).toMatchObject({ question: 'What?', firstParagraph: { start: 4, end: 4 } });
  });
});

describe('where the answer goes', () => {
  test('of two alike, under the one that is open', () => {
    const text = `${ask('What?')}\n\nRain.\n\n${ask('What?')}\n\n\n`;
    expect(answerCursor(text, { question: 'What?', sourceRef: standingAsks(text)[0]?.sourceRef ?? '' })?.line).toBe(8); // Line 7 stays empty: words on it would run on in the question.
  });
  test('a word came under it meanwhile: behind that word', () => {
    const text = `${ask('What?')}\n\nRain.\n`;
    expect(answerCursor(text, { question: 'What?', sourceRef: standingAsks(text)[0]?.sourceRef ?? '' })).toEqual({ line: 3, ch: 5 });
  });
  test('gone: nowhere', () => { expect(answerCursor('Rain.', { question: 'What?', sourceRef: 'x' })).toBeNull(); });
});

describe('the day of a note', () => {
  const day = (name: string, format = 'YYYY-MM-DD'): string => dayOfNote({ path: `Sittings/${name}.md`, stat: { ctime: Date.UTC(2020, 0, 5, 12) } } as TFile, 'Sittings', format);
  test('by its name, in the form that is set, or else when it was made', () => {
    expect(day('2026-03-01')).toBe('2026-03-01');
    expect(day('2026-03-01 rain')).toBe('2026-03-01');
    expect(day('01.03.2026', 'DD.MM.YYYY')).toBe('2026-03-01');
    expect(day('2026/03/01', 'YYYY/MM/DD')).toBe('2026-03-01');
    expect(day('2026-05-01', 'YYYY-DD-MM')).toBe('2026-01-05');
    expect(day('2026-03-01 rain', 'YYYY-MM-DD w')).toBe('2026-03-01');
    expect(day('01.03.2026 (conflicted copy 2027-01-01 101010)', 'DD.MM.YYYY')).toBe('2026-03-01');
    expect(day('River')).toBe('2020-01-05');
  });
  test('a copy is known by its name', () => {
    for (const name of ['2026-03-01.sync-conflict-20260301-101010-ABCDEFG', '2026-03-01 (conflicted copy 2026-03-02 101010)', '2026-03-01 (Conflicted copy laptop 202603021010)', '2026-03-01 1', '2026-03-01 (1)']) expect([name, isCopyName(name)]).toEqual([name, true]);
    for (const name of ['2026-03-01', '2026-03-01 rain', 'Chapter 2']) expect([name, isCopyName(name)]).toEqual([name, false]);
  });
});

test('a note that comes into the vault is a new day when it is of today or later, and neither a copy nor a template', () => {
  const { app } = fakeVault({});
  const isNew = (name: string): boolean => isNewDay(app, { path: `Sittings/${name}.md`, basename: name.slice(name.lastIndexOf('/') + 1), stat: { ctime: Date.UTC(2026, 2, 1, 12) } } as TFile, 'Sittings', '2026-03-01');
  expect(['2026-03-01', '2026-03-02', '2026-03-01 rain', 'River'].map(isNew)).toEqual([true, true, true, true]);
  expect(['2026-02-28', '2025-03-01', '2026-03-01 (conflicted copy 2026-03-01 101010)', '2026-03-01 1', 'Templates/2026-03-01'].map(isNew)).toEqual([false, false, false, false, false]);
});

test('the note with the name of today is a new day in every form that names can have', () => {
  const { app } = fakeVault({});
  const wrong: string[] = [];
  for (const format of ['YYYY-MM-DD', 'YYYY-MM-DD w', 'YYYY-MM-DD E', 'YYYY-MM-DD HH', 'gggg-[W]ww', 'YYYY-MM', 'YYYY-DD-MM', 'YYYY/MM/DD', 'DD.MM.YYYY', 'dddd']) {
    Object.assign(app, { internalPlugins: { getPluginById: (id: string) => (id === 'daily-notes' ? { enabled: true, instance: { options: { folder: 'Sittings', format } } } : null) } });
    for (let i = 0; i < 366; i++) {
      const now = moment('2026-01-01T09:30:00').add(i, 'days');
      const name = now.format(format);
      const file = { path: `Sittings/${name}.md`, basename: name.slice(name.lastIndexOf('/') + 1), stat: { ctime: +now } } as TFile;
      if (!isNewDay(app, file, 'Sittings', now.format('YYYY-MM-DD'), +now)) wrong.push(`${format}: ${name}`);
    }
    const now = moment('2026-07-15T09:30:00');
    const old = now.clone().subtract(2, 'months').format(format);
    if (format !== 'dddd' && isNewDay(app, { path: `Sittings/${old}.md`, basename: old.slice(old.lastIndexOf('/') + 1), stat: { ctime: +now } } as TFile, 'Sittings', '2026-07-15', +now)) wrong.push(`old, ${format}: ${old}`);
  }
  expect(wrong).toEqual([]);
});

const KINDS = ['open', 'written', 'let go'] as const;
/** Some days in which a few questions are asked, answered, let go and asked again; more than one note can be of a day. */
function history(r: () => number): Day[] {
  const n = 1 + Math.floor(r() * 9);
  return Array.from({ length: n }, () => `2026-01-${10 + Math.floor(r() * 7)}`).sort().reverse().map((day, i) => {
    const asks = Array.from({ length: Math.floor(r() * 4) }, () => {
      const key = `k${Math.floor(r() * 5)}`;
      return { key, question: key, sourceRef: key, about: '', state: KINDS[Math.floor(r() * 3)] ?? 'open' };
    });
    return { file: { path: `${i}` } as TFile, day, facts: { asks, closes: [...asks.filter((a) => a.state !== 'open').map((a) => a.key), ...(r() < 0.2 ? [`k${Math.floor(r() * 5)}`] : [])] } };
  });
}

test('4,000 histories: open is what was asked on its last day and not closed on that day, once each', () => {
  const r = mulberry32(130);
  for (let i = 0; i < 4000; i++) {
    const days = history(r);
    const want = new Set<string>();
    for (const key of ['k0', 'k1', 'k2', 'k3', 'k4']) {
      const asked = days.filter((d) => d.facts?.asks.some((a) => a.key === key && a.state === 'open')).map((d) => d.day).sort().at(-1);
      const closed = days.filter((d) => d.facts?.closes.includes(key)).map((d) => d.day).sort().at(-1);
      if (asked && (!closed || closed < asked)) want.add(key);
    }
    const all = openIn(days);
    expect(all.map((a) => a.key).sort()).toEqual([...want].sort());
    // Read in part, the list is the beginning of the whole list: a row is never taken back by an older note.
    const part = openIn(days.map((d, j) => (j < i % (days.length + 1) ? d : { ...d, facts: null })));
    expect(all.slice(0, part.length)).toEqual(part);
  }
});

describe('the reader', () => {
  const folders = { sittingsFolder: 'Sittings', bankFolder: 'Bank' };
  const bank = '---\nkind: bank\n---\n- What? ^q1\n- And? ^q2\n- Where next? #role/bookmark ^q3\n';
  const read = async (app: App): Promise<{ reader: LeftOpen; rows: () => LeftAsk[] }> => {
    const reader = new LeftOpen(app, folders, () => {});
    reader.want(Infinity);
    while (!reader.isSettled) await new Promise((done) => { setTimeout(done, 1); });
    return { reader, rows: () => [...reader.rows] };
  };
  const seen = async (notes: Record<string, string>): Promise<string[]> => (await read(fakeVault({ 'Bank/own.md': bank, ...notes }).app)).rows().map((r) => `${r.question} ${r.file.basename}`);

  test('an answer on a later day closes it; one asked again later is open again', async () => {
    expect(await seen({ 'Sittings/2026-01-01.md': ask('What?'), 'Sittings/2026-01-02.md': `${ask('What?')}\n\nRain.` })).toEqual([]);
    expect(await seen({ 'Sittings/2026-01-01.md': `${ask('What?')}\n\nRain.`, 'Sittings/2026-01-02.md': ask('What?') })).toEqual(['What? 2026-01-02']);
  });
  test('the question a day closes with is not one that was left', async () => {
    expect(await seen({ 'Sittings/2026-01-01.md': ask('Where next?', 'q3') })).toEqual([]);
  });
  test('a bank question whose words were put better is the same question', async () => {
    expect(await seen({ 'Sittings/2026-01-01.md': ask('Wat?'), 'Sittings/2026-01-02.md': `${ask('What?')}\n\nRain.` })).toEqual([]);
  });
  test('two questions about one paragraph are two', async () => {
    const about = (q: string): string => `> [!ask] ${q}\n> from [[Pieces/River#^abc123]]\n> > The river rose.`;
    const notes = { 'Pieces/River.md': 'The river rose. ^abc123\n', 'Sittings/2026-01-01.md': `${about('Why?')}\n\nRain.\n\n${about('How?')}` };
    expect(await seen(notes)).toEqual(['How? 2026-01-01']);
    expect((await read(fakeVault(notes).app)).rows()[0]?.about).toBe('The river rose.');
  });
  test('notes elsewhere, and templates, ask nothing', async () => {
    expect(await seen({ 'Notes/x.md': ask('What?'), 'Sittings/Templates/Day.md': ask('And?', 'q2') })).toEqual([]);
  });
  test('it looks no further back than it has to', async () => {
    const notes = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`Sittings/${new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10)}.md`, ask(`Q${i}?`, `n${i}`)]));
    const { app } = fakeVault(notes);
    let reads = 0;
    const { cachedRead } = app.vault;
    app.vault.cachedRead = (file) => { reads++; return cachedRead.call(app.vault, file); };
    const reader = new LeftOpen(app, folders, () => {});
    reader.want(4);
    while (!reader.isSettled) await new Promise((done) => { setTimeout(done, 1); });
    expect(reader.rows.slice(0, 2).map((r) => r.question)).toEqual(['Q199?', 'Q198?']);
    expect(reads).toBeLessThan(10);
  });
});

test('the search holds every word, in any order, and does not mind accents', () => {
  const row = { question: 'Où est la rivière?', about: 'It rained.', file: { basename: '2026-03-01' } };
  expect(['riviere ou', 'RAINED 2026-03', ''].map((q) => holdsWords(row, q))).toEqual([true, true, true]);
  expect(holdsWords(row, 'riviere snow')).toBe(false);
});
