import { afterAll, beforeAll, expect, test } from 'bun:test';
import { parseAsks } from '../src/asks';
import { graduate } from '../src/graduation';
import { Refused } from '../src/refusal';
import { graduatesOf, planTakeBack, takeBack } from '../src/take-back';
import { threadsOf } from '../src/threads';
import { fakeVault, mulberry32 } from './fake-vault';

// Graduations and ways back in a vault that has everything a guess could take
// for a Piece: conflict copies, Pieces merged into each other and into essays,
// notes that quote an answer, namesakes, a new note under the old name of a
// Piece, notes of the same day, and code, quotes and tables in the answers. After each act:
// every word that somebody wrote stands as many times as before it, no note but
// the Piece that was named is in the trash, and a refusal changed nothing.

const { setTimeout: later } = globalThis;
beforeAll(() => { globalThis.setTimeout = ((job: () => void) => later(job, 0)) as unknown as typeof setTimeout; });
afterAll(() => { globalThis.setTimeout = later; });

const DAYS = ['Sittings/2026-05-04.md', 'Sittings/2026-05-05.md'];
const F = '```';
/** Blocks whose lines can be taken for the start of code, for a heading, or for a part of the question. */
const BLOCKS: ((word: string) => string)[] = [
  (w) => `- step\n- ${F}js\n  run ${w}\n  ${F}\n- done`,
  (w) => `1. ${F}\n   run ${w}\n   ${F}`,
  (w) => `${F}run ${w}${F}`,
  (w) => `> ${F}\n> run ${w}`,
  (w) => `${F}sh\n# run ${w}\n\nend\n${F}`,
  (w) => `~~~\n${F}\n${w}\n~~~`,
  (w) => `> quoted ${w}`,
  (w) => `| a | ${w} |\n|---|---|\n| 1 | ${F} |\n\n^t${w}`,
  (w) => `Title ${w}\n---`,
  (w) => `%%\n# note ${w}\n%%`,
];
const RUNS = Number(process.env['RUNS'] ?? 150);
const SEED = Number(process.env['SEED'] ?? 1);

/** How often each written word stands in the vault. Every paragraph here has a word of its own, `w12`. */
const wordsOf = (notes: Record<string, string>): Record<string, number> => {
  const all: Record<string, number> = {};
  for (const w of Object.values(notes).join('\n').match(/\bw\d{1,4}\b/g) ?? []) all[w] = (all[w] ?? 0) + 1;
  return all;
};
/** Each word in a daily note, with the question it stands under, or none. */
const answered = (text: string): [word: string, question: string][] => {
  const lines = text.split('\n');
  const asks = parseAsks(text);
  return lines.flatMap((line, i) => {
    const ask = asks.find((a) => a.answer.start <= i && i < a.answer.end);
    return (line.match(/\bw\d{1,4}\b/g) ?? []).map((w): [string, string] => [w, ask?.question ?? '']);
  });
};
/** A note without what a link to a block names: that is all that may change in a note that is no part of it. */
const unlinked = (text: string): string => text.replace(/\[\[[^\]|#\n]*(#\^)/g, '[[$1');

test(`random histories with ${RUNS} vaults`, async () => {
  const random = mulberry32(SEED);
  const pick = <T>(all: readonly T[]): T => all[Math.floor(random() * all.length)] as T;
  const seen: Record<string, number> = {};
  const did = (what: string): void => { seen[what] = (seen[what] ?? 0) + 1; };
  for (let run = 0; run < RUNS; run++) {
    let n = 0;
    const word = (): string => `w${n++}`;
    const daily = (day: string): string => {
      const parts = [`Morning ${word()}.\n\n## Asked\n\n`];
      const ids: string[] = [];
      for (let i = 0; i < 2 + Math.floor(random() * 3); i++) {
        const from = ids.length && random() < 0.4 ? `${day.slice(0, -3)}#^${pick(ids)}` : `Bank/q#^b${pick([1, 2, 3])}`;
        const id = random() < 0.7 ? `i${n}` : null;
        if (id) ids.push(id);
        const question = pick(['the same one?', `question ${i}?`]);
        parts.push(`> [!ask] ${question}\n> from [[${from}]]\n\n${random() < 0.9 ? `Answer ${word()}.${id ? ` ^${id}` : ''}\n\n${random() < 0.4 ? `More ${word()}.\n\n` : ''}${random() < 0.4 ? `${pick(BLOCKS)(word())}\n\n` : ''}` : ''}`);
        if (random() < 0.2) parts.push(`## ${pick(['Noon', 'question 1?'])}\n\nThen ${word()}.\n\n`);
      }
      return `---\nanswers:\n  - "[[Bank/q#^b1]]"\n---\n${parts.join('')}`;
    };
    const v = fakeVault({
      [DAYS[0]!]: daily(DAYS[0]!),
      [DAYS[1]!]: daily(DAYS[1]!),
      'Bank/q.md': '- a ^b1\n- b ^b2\n- c ^b3\n',
      'Notes/essay.md': `---\ntags: [long]\ndate: 2026-05-04\n---\nEssay ${word()}.\n\n## Chapter\n\nIt ${word()}.\n\n## question 1?\n\nMine ${word()}.\n`,
      'Notes/tea.md': `---\ndate: 2026-05-04\n---\nTea ${word()}.\n`,
      'Notes/plan.md': `I will write [[P0]] and [[P1#the same one?]] ${word()}.\n`,
    });
    const { vault, fileManager } = v.app;
    const asked = new Map(DAYS.flatMap((d) => answered(v.text(d))));
    const edit = (path: string, change: (t: string) => string) => vault.process(v.file(path), change);
    /** Notes that hold what graduated: all that may lose words or go. */
    const pieces = new Set<string>();
    const log: string[] = [];
    const act = async (name: string, may: () => string[], job: () => Promise<unknown>): Promise<void> => {
      const before = v.notes();
      const gone = v.trash.length;
      log.push(name);
      try {
        await job();
        did(name.split(' ')[0]!);
        if (name.startsWith('back') && log.some((l) => l.startsWith('merge'))) did('back after a merge');
      } catch (e) {
        if (!(e instanceof Refused)) throw e;
        did(`${name.split(' ')[0]!} refused`);
        log.push(`  refused: ${e.message}`);
        expect(v.notes()).toEqual(before);
        expect(v.trash).toHaveLength(gone);
        return;
      }
      const after = v.notes();
      expect(wordsOf(after)).toEqual(wordsOf(before));
      // Under its own question again, not under one that reads the same.
      for (const [w, question] of DAYS.flatMap((d) => answered(v.text(d)))) if (question && asked.has(w)) expect([w, question]).toEqual([w, asked.get(w)!]);
      for (const path of v.trash.slice(gone)) expect(may()).toContain(path);
      for (const [path, text] of Object.entries(before)) if (!may().includes(path)) expect([path, unlinked(after[path] ?? 'gone')]).toEqual([path, unlinked(text)]);
      if (process.env['FAULT'] && v.trash.length > gone) await vault.process(v.file('Notes/tea.md'), (t) => t.replace(/w\d+/, ''));
    };
    try {
      for (let step = 0; step < 14; step++) {
        const day = pick(DAYS);
        const threads = threadsOf(v.text(day), (path) => v.app.metadataCache.getFirstLinkpathDest(path, day)?.path === day);
        const here = [...pieces].filter((p) => v.file(p));
        const kind = random();
        if (kind < 0.3 && threads.length) {
          const title = `P${step}`;
          let made: string[] = [];
          await act(`out ${day} ${title}`, () => [day, ...made], async () => {
            made = (await graduate(v.app, v.file(day), v.text(day), [{ thread: pick(threads), title, folder: 'Pieces' }])).pieces.map((p) => p.path);
            made.forEach((p) => pieces.add(p));
          });
        } else if (kind < 0.6) {
          const from = pick([...DAYS, ...here, ...here, ...Object.keys(v.notes())]);
          let may: string[] = [];
          await act(`back ${from}`, () => may, async () => {
            const one = pick(await graduatesOf(v.app, v.file(from)));
            may = [one.daily.path, ...(one.piece ? [one.piece.path] : [])];
            const plan = await planTakeBack(v.app, one);
            await takeBack(v.app, plan);
            if (one.piece) expect([...pieces]).toContain(one.piece.path);
          });
        } else if (kind < 0.68 && here.length) {
          // Obsidian's "Merge entire file with": the words at the end, and every link to it changed.
          const from = pick(here.filter((p) => p !== 'Notes/essay.md'));
          if (!from) continue;
          const to = pick([...here.filter((p) => p !== from), 'Notes/essay.md']);
          log.push(`merge ${from} ${to}`);
          did('merge');
          const body = v.text(from).replace(/^---\n[\s\S]*?\n---\n/, '');
          const title = /^title: .*$/m.exec(v.text(from))?.[0] ?? 'x: 1';
          await edit(to, (t) => `${t.trimEnd()}\n\n${body}`.replace(/^---\n(?:title: .*\n)?/, `---\n${title}\n`));
          for (const path of Object.keys(v.notes())) await edit(path, (t) => t.replaceAll(`[[${from.slice(0, -3)}`, `[[${to.slice(0, -3)}`));
          await fileManager.trashFile(v.file(from));
          pieces.delete(from);
          pieces.add(to);
        } else if (kind < 0.72 && here.length) {
          // Renamed outside Obsidian: no link follows. Then a new note gets the old name, the title and a question.
          const from = pick(here.filter((p) => p !== 'Notes/essay.md'));
          if (!from) continue;
          const text = v.text(from);
          await fileManager.trashFile(v.file(from));
          await vault.create(`Else/outside ${step}.md`, text);
          pieces.delete(from);
          pieces.add(`Else/outside ${step}.md`);
          const heading = /^## .*$/m.exec(text)?.[0] ?? '## question 1?';
          await vault.create(from, `${/^---\n[\s\S]*?\n---\n/.exec(text)?.[0] ?? ''}${heading}\n\nAnew ${word()}.\n`);
          log.push(`outside ${from} Else/outside ${step}.md`);
          did('outside');
        } else if (kind < 0.76) {
          const copy = `${day.slice(0, -3)} (conflict ${step}).md`;
          log.push(`conflict ${copy}`);
          did('conflict');
          await vault.create(copy, v.text(day));
        } else if (kind < 0.84) {
          const from = pick([...DAYS, ...here]);
          const line = pick(v.text(from).split('\n').filter((l) => /^(Answer|More) w/.test(l)));
          log.push(`quote ${from} ${line}`);
          did('quote');
          if (line) await vault.create(`Notes/quote ${step}.md`, `---\n${pick(['', 'date: 2026-05-04\n', 'title: "P1"\n'])}answers:\n  - "[[Bank/q#^b1]]"\n---\n## question 1?\n\n${random() < 0.5 ? line : line.replace(/ \^.*$/, '')}\n`);
        } else if (kind < 0.88) {
          const path = `Else/P${pick([0, 1, 2, 3])}.md`;
          if (!v.file(path)) await vault.create(path, `A namesake ${word()}.\n`);
          did('namesake');
        } else if (kind < 0.9) {
          const copies = Object.keys(v.notes()).filter((p) => p.includes('(conflict'));
          if (copies.length) await fileManager.trashFile(v.file(pick(copies)));
        } else if (here.length) {
          const path = pick(here);
          const lines = v.text(path).split('\n');
          const top = lines.indexOf('---', 1) + 1;
          const at = top + Math.floor(random() * (lines.length - top + 1));
          const text = pick([`Later ${word()}.`, `## Mine\n\nOwn ${word()}.`, `### Below\n\nUnder ${word()}.`, pick(BLOCKS)(word()), pick(BLOCKS)(word())]);
          log.push(`write ${path} at ${at}: ${JSON.stringify(text)}`);
          did('write');
          await edit(path, () => [...lines.slice(0, at), '', text, '', ...lines.slice(at)].join('\n'));
        }
      }
      expect(v.notes()['Notes/tea.md']).toContain('w');
    } catch (e) {
      console.log(run, log.join('\n'), JSON.stringify(v.notes(), null, 1));
      throw e;
    }
  }
  if (process.env['RUNS']) console.log(seen);
  expect(seen['back']).toBeGreaterThan(RUNS / 2);
}, 600_000);
