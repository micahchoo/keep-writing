// A question that is answered again: where the new one goes, what stands in it, and that no old note is changed.

import { describe, expect, test } from 'bun:test';
import { asksIn, parseAsks, standingAsks } from '../src/asks';
import { Interview } from '../src/interview';
import type { InterviewSurface } from '../src/interview';
import { oldText } from '../src/read-again';
import { DEFAULT_SETTINGS } from '../src/settings';
import { fakeVault } from './fake-vault';

const BANK = '---\nkind: bank\n---\n\n- which chair is nearest? ^b1\n- who phoned last? ^b2\n';
const ask = (q: string, from: string, answer: string): string => `> [!ask] ${q}\n> from [[${from}]]\n\n${answer}\n`;
const day = (answer: string, id = 'b1'): string => `---\nanswers:\n  - "[[Bank/lab#^${id}]]"\n---\n## Asked\n\n${ask('which chair is nearest?', `Bank/lab#^${id}`, answer)}`;
const A = 'Sittings/2024-03-01.md';
const B = 'Sittings/2025-03-01.md';
const NOW = 'Sittings/2026-12-24.md';

function setUp(notes: Record<string, string>) {
  const v = fakeVault({ 'Bank/lab.md': BANK, [NOW]: '## Asked\n', ...notes });
  const said: string[] = [];
  const surface: InterviewSurface = { placeCursor: () => true, notice: (m) => { said.push(m); }, settle: async () => {}, leave: async () => {} };
  const i = new Interview({ app: v.app, settings: { ...DEFAULT_SETTINGS, sittingsFolder: 'Sittings', bankFolder: 'Bank', writingFolders: ['Sittings', 'Pieces'] }, model: { available: false } } as never, surface);
  const at = (path: string, words: string) => ({ file: v.file(path), document: v.text(path), line: v.text(path).split('\n').findIndex((l) => l.includes(words)) });
  const again = async (path: string, words: string, into = NOW) => i.answerAgain(v.file(into), await i.againFrom(at(path, words)));
  return { v, i, said, at, again };
}

describe('an answer is answered again', () => {
  test('the question goes into today’s note, with all of the old answer closed in it, and the old note keeps its bytes', async () => {
    const old = day('The green chair by the stove. ^aaa111\n\nIt has one short leg.');
    const { v, again } = setUp({ [B]: old });
    expect(await again(B, 'short leg')).toBeNull();
    expect(v.text(NOW)).toBe(`## Asked

> [!ask] which chair is nearest?
> from [[Bank/lab#^b1]]
>
> > [!quote]- What you wrote in [[Sittings/2025-03-01#^aaa111|2025-03-01]]
> > The green chair by the stove.
> >
> > It has one short leg.

`);
    expect(v.text(B)).toBe(old);
    expect(v.writes.map((w) => w.path)).toEqual([NOW]);
  });

  test('an old answer that was never finished is in it too, and an old question without one is not', async () => {
    const open = `## Asked\n\n${ask('which chair is nearest?', 'Bank/lab#^b1', '')}`;
    const rough = `## Asked\n\n${ask('which chair is nearest?', 'Bank/lab#^b1', 'The first chair.')}`;
    const { v, again } = setUp({ [A]: rough, 'Sittings/2024-06-01.md': open, [B]: day('The second chair. ^bbb222') });
    await again(B, 'second');
    expect(v.text(NOW)).toMatch(/The first chair\.[\s\S]*The second chair\./);
    expect(v.text(NOW)).not.toContain('2024-06-01');
    expect(v.text(A)).toBe(rough);
  });

  test('a third time: both answers, the oldest first, from whichever of them it began', async () => {
    for (const from of [A, B]) {
      const { v, again } = setUp({ [A]: day('The first chair. ^aaa111'), [B]: day('The second chair. ^bbb222') });
      await again(from, 'chair. ^');
      const folds = v.text(NOW).split('\n').filter((l) => /What you wrote|The (first|second)/.test(l));
      expect(folds).toEqual(['> > [!quote]- What you wrote in [[Sittings/2024-03-01#^aaa111|2024-03-01]]', '> > The first chair.', '> > [!quote]- What you wrote in [[Sittings/2025-03-01#^bbb222|2025-03-01]]', '> > The second chair.']);
    }
  });

  test('of many answers three come with their words, the one pointed at among them, and ten as links', async () => {
    const days = Array.from({ length: 20 }, (_, n) => `Sittings/2025-01-${String(n + 1).padStart(2, '0')}.md`);
    const { v, again } = setUp(Object.fromEntries(days.map((p, n) => [p, day(`Answer number ${n + 1}. ^aaaa${String(n + 10)}`)])));
    await again(days[4] ?? '', 'Answer number 5.');
    const text = v.text(NOW);
    expect(text.match(/Answer number \d+/g)).toEqual(['Answer number 5', 'Answer number 19', 'Answer number 20']);
    expect(text.match(/\[\[Sittings/g)?.length).toBe(13);
    expect(text).toContain('7 older ones are not named.');
  });

  test('one that was never finished has no id and no link; it is found by the press, and its address is that of its words', async () => {
    const old = `## Asked\n\n${ask('which chair is nearest?', 'Bank/lab#^b1', 'The blue one.')}`;
    const { v, again } = setUp({ [B]: old });
    await again(B, 'The blue one.');
    expect(v.text(NOW)).toMatch(/What you wrote in \[\[Sittings\/2025-03-01#\^kw-[a-z0-9]{7}\|2025-03-01\]\]\n> > The blue one\./);
    expect(v.text(B)).toBe(old);
  });

  test('a question that is in today’s note already is not asked twice', async () => {
    const { v, again } = setUp({ [B]: day('The green chair. ^aaa111') });
    await again(B, 'green');
    const once = v.text(NOW);
    expect((await again(B, 'green'))?.question).toBe('which chair is nearest?');
    expect(v.text(NOW)).toBe(once);
  });

  test('what it was asked about comes with it: quoted words, or the answer that a follow-up came from', async () => {
    const quoted = `## Asked\n\n> [!ask] who was thirsty?\n> from [[Pieces/Well#^kw-0000001]]\n> > The well was dry.\n\nMy aunt was.\n`;
    const follow = `${day('The green chair. ^aaa111')}\n${ask('Which shelf held it?', 'Sittings/2025-03-01#^aaa111', 'The top one.')}`;
    const { v, again } = setUp({ 'Pieces/Well.md': 'The well was dry.\n', [A]: quoted, [B]: follow });
    await again(A, 'My aunt');
    await again(B, 'The top one');
    expect(v.text(NOW)).toContain('> [!ask] who was thirsty?\n> from [[Pieces/Well#^kw-0000001]]\n> > The well was dry.\n>\n> > [!quote]- What you wrote in');
    expect(v.text(NOW)).toContain('> [!ask] Which shelf held it?\n> from [[Sittings/2025-03-01#^aaa111]]\n> > The green chair.\n>\n> > [!quote]- What you wrote in');
    expect(standingAsks(v.text(NOW)).map((a) => [a.state, a.pasted, a.again])).toEqual([['open', 'The well was dry.', true], ['open', 'The green chair.', true]]);
  });

  test('another question about the same paragraph is another question', async () => {
    const two = (q: string, a: string): string => `---\nanswers:\n  - "[[Pieces/Well#^w1]]"\n---\n## Asked\n\n${ask(q, 'Pieces/Well#^w1', a)}`;
    const { v, again } = setUp({ 'Pieces/Well.md': 'The well was dry. ^w1\n', [A]: two('who was thirsty?', 'My aunt.'), [B]: two('who dug it?', 'Nobody knows.') });
    await again(B, 'Nobody');
    expect(v.text(NOW)).not.toContain('My aunt');
  });

  test('a link to its own note says which note, when the words stand in another', async () => {
    const { v, again } = setUp({ [B]: day('As I said in [[#^zzz999|the morning]]. ^aaa111') });
    await again(B, 'As I said');
    expect(v.text(NOW)).toContain('> > As I said in [[Sittings/2025-03-01#^zzz999|the morning]].');
  });

  test('it refuses where there is nothing to answer again, and writes nothing', async () => {
    const { v, again } = setUp({ [B]: `Words.\n\n${day('')}`, 'Pieces/x.md': 'Words.\n' });
    await expect(again(B, 'Words.')).rejects.toThrow('Put the cursor in an answer');
    await expect(again(B, '[!ask]')).rejects.toThrow('Nothing is written under this question yet');
    await expect(again('Pieces/x.md', 'Words')).rejects.toThrow('Open the daily note');
    expect(v.writes).toEqual([]);
  });
});

describe('from the other places', () => {
  test('Ask my own: a question with an answer brings the answer, also one that left with a piece', async () => {
    const piece = '---\ntitle: Chairs\ndate: 2024-06-01\nanswers:\n  - "[[Bank/lab#^b1]]"\n---\n## which chair is nearest?\n\nThe one in the hall. ^ccc333\n\nIt creaks.\n\n## who sat there?\n\nNobody.\n';
    const { v, i } = setUp({ 'Pieces/Chairs.md': piece, [B]: day('The green chair. ^aaa111') });
    const chair = (await i.shelf(v.file(NOW))).find((s) => s.question.text.startsWith('which'));
    if (!chair) throw new Error('not on the shelf');
    await i.askShelved(v.file(NOW), chair.question);
    expect(v.text(NOW)).toContain('> > [!quote]- What you wrote in [[Pieces/Chairs#^ccc333|Chairs]]\n> > The one in the hall.\n> >\n> > It creaks.\n>\n> > [!quote]- What you wrote in [[Sittings/2025-03-01#^aaa111|2025-03-01]]\n> > The green chair.\n\n');
    expect(v.text(NOW)).not.toContain('Nobody');
  });

  test('Ask my own: a question without an answer is asked as before', async () => {
    const { v, i } = setUp({});
    const chair = (await i.shelf(v.file(NOW)))[0];
    if (chair) await i.askShelved(v.file(NOW), chair.question);
    expect(v.text(NOW)).toBe('## Asked\n\n> [!ask] which chair is nearest?\n> from [[Bank/lab#^b1]]\n\n');
  });

  test('a piece whose heading was changed is named, and says nothing it does not know', async () => {
    const { v, i } = setUp({ 'Pieces/Chairs.md': '---\nanswers:\n  - "[[Bank/lab#^b1]]"\n---\n## My chairs\n\nThe one in the hall. ^ccc333\n' });
    const chair = (await i.shelf(v.file(NOW))).find((s) => s.question.text.startsWith('which'));
    if (chair) await i.askShelved(v.file(NOW), chair.question);
    expect(v.text(NOW)).toContain('> > [!quote]- What you wrote in [[Pieces/Chairs|Chairs]]\n> > Only the links are here.');
  });

  test('from a text on its page, which can have moved in its note', async () => {
    const LONG = 'We walked to the well before the heat came, and my grandmother counted the steps aloud on the way.';
    const { v, i } = setUp({ [B]: day(`${LONG} ^aaa111`) });
    const text = await oldText(v.app, { writingFolders: ['Sittings'], sittingsFolder: 'Sittings', bankFolder: 'Bank' }, new Set(), null, () => 0, new Date('2026-12-24'));
    if (!text) throw new Error('no text');
    await v.app.vault.process(v.file(B), (t) => t.replace('## Asked', 'A line.\n\n## Asked'));
    await i.answerAgain(v.file(NOW), await i.againFromText(text));
    expect(v.text(NOW)).toContain(`> > ${LONG}`);
  });
});

test('Finish keeps the new answer as any other, and says that the old one is there; the model gets the new one alone', async () => {
  const { v, i, said, again, at } = setUp({ [B]: day('The green chair. ^aaa111') });
  await again(B, 'green');
  await v.app.vault.process(v.file(NOW), (t) => `${t.trimEnd()}\n\nNow I sit on the floor.\n`);
  expect(await i.finish(at(NOW, 'floor'))).toBe(true);
  expect(said.at(-1)).toBe('Answer kept, and linked to its question. What you wrote before is folded in the question.');
  expect(v.text(NOW)).toMatch(/Now I sit on the floor\. \^[a-z0-9]{6}/);
  expect(v.frontmatter(NOW)['answers']).toEqual(['[[Bank/lab#^b1]]']);
  expect(asksIn(v.app, v.file(NOW), v.text(NOW))[0]?.answered).toBe(true);
  const [only] = parseAsks(v.text(NOW));
  expect(only?.firstParagraphText).not.toContain('green');
});
