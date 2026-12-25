import { describe, expect, test } from 'bun:test';
import { appendAsk, askWithId, endsKeptAnswer, idStands, keptId, markAnswered, parseAsks, questionsAbout } from '../src/asks';
import type { Ask } from '../src/asks';
import { fakeVault } from './fake-vault';

const sitting = `---
about: "[[me]]"
answers:
  - "[[Bank/questions for meaningful introductions#^b17850831]]"
---

## Asked

> [!ask] what do you get complimented on the most?
> from [[Bank/questions for meaningful introductions#^b17850831]]

My patience, mostly. People say I wait well. ^k3m9x1

And a second paragraph.

> [!ask] what's something you've put on hold?
> from [[Bank/questions for meaningful introductions#^b18645301]]
> due: 2026-09-20

`;

describe('parseAsks', () => {
  const answered = new Set(['Bank/questions for meaningful introductions#^b17850831']);
  const asks = parseAsks(sitting, (src) => answered.has(src));

  test('finds both asks with question, source and due', () => {
    expect(asks).toHaveLength(2);
    expect(asks[0]!.question).toBe('what do you get complimented on the most?');
    expect(asks[0]!.sourceRef).toBe('Bank/questions for meaningful introductions#^b17850831');
    expect(asks[0]!.due).toBeUndefined();
    expect(asks[1]!.due).toBe('2026-09-20');
  });

  test('answer range runs from callout end to the next ask', () => {
    const a = asks[0]!;
    expect(a.callout).toEqual({ start: 8, end: 9 });
    expect(a.answer).toEqual({ start: 10, end: 15 });
    expect(a.firstParagraph).toEqual({ start: 11, end: 11 });
  });

  test('an ask with only blank lines after it has no answer', () => {
    expect(asks[1]!.firstParagraph).toBeNull();
    expect(asks[1]!.answer.end).toBe(20);
  });

  test('answered-ness comes from the callback over the source ref', () => {
    expect(asks[0]!.answered).toBe(true);
    expect(asks[1]!.answered).toBe(false);
  });

  test('a heading ends the answer', () => {
    const md = `> [!ask] q\n> from [[Bank/x#^a1]]\n\nanswer\n\n## Notes\nnot an answer\n`;
    const [a] = parseAsks(md);
    expect(a!.answer).toEqual({ start: 2, end: 5 });
  });
});

describe('appendAsk', () => {
  test('appends after the last ask in ## Asked, one blank line, cursor line', () => {
    const { text, cursorLine } = appendAsk(sitting, 'who have you taken for granted?', 'Bank/q#^b18666571');
    const lines = text.split('\n');
    expect(lines[cursorLine]).toBe('');
    expect(lines[cursorLine - 1]).toBe('');
    expect(lines[cursorLine - 2]).toBe('> from [[Bank/q#^b18666571]]');
    expect(lines[cursorLine - 3]).toBe('> [!ask] who have you taken for granted?');
    expect(lines[cursorLine - 4]).toBe('');
    expect(cursorLine).toBe(lines.length - 1);
  });

  test('creates the heading when missing and writes due', () => {
    const { text } = appendAsk('---\nabout: "[[me]]"\n---\n', 'q?', 'Bank/learning#^l1', { due: '2026-09-20' });
    expect(text).toBe('---\nabout: "[[me]]"\n---\n\n## Asked\n\n> [!ask] q?\n> from [[Bank/learning#^l1]]\n> due: 2026-09-20\n\n');
  });

  test('keeps a following section below the new ask', () => {
    const md = '## Asked\n\n> [!ask] a\n> from [[B#^1]]\n\nans\n\n## Later\ntext\n';
    const { text, cursorLine } = appendAsk(md, 'b', 'B#^2');
    const lines = text.split('\n');
    expect(lines[cursorLine + 1]).toBe('## Later');
    expect(lines.slice(0, 6).join('\n')).toBe(md.split('\n').slice(0, 6).join('\n'));
  });
});

describe('from-lines written before the two jars', () => {
  test('an old `about [[...]]` clause after the link is ignored; the source is still read', () => {
    const md = '## Asked\n\n> [!ask] what in [[Blender]] can you almost do?\n> from [[Bank/craft#^c-034]] about [[Blender]]\n\nRigging.\n';
    const [a] = parseAsks(md, (src) => src === 'Bank/craft#^c-034');
    expect(a?.sourceRef).toBe('Bank/craft#^c-034');
    expect(a?.answered).toBe(true);
  });
});

describe('revisit asks', () => {
  const ref = 'Pieces/2021-feeling-through-the-cities-koramangala#^p-004';

  test('appendAsk with paste quotes the paragraph under the from-line, after due: below them it would run on in the quote', () => {
    const { text, cursorLine } = appendAsk('## Asked\n', 'what did the buffaloes see that you left out?', ref, {
      paste: 'The buffaloes did not look up.\nThe procession went past.',
      due: '2026-09-20',
    });
    expect(text).toBe(
      '## Asked\n\n> [!ask] what did the buffaloes see that you left out?\n' +
        `> from [[${ref}]]\n> due: 2026-09-20\n> > The buffaloes did not look up.\n> > The procession went past.\n\n`,
    );
    expect(text.split('\n')[cursorLine]).toBe('');
  });

  // Nothing writes an embed since 2026-09-29; Sittings written before still hold them.
  test('parseAsks reads an old embedded ask: source from the from-line, the embed swallowed into the callout', () => {
    const md = `## Asked\n\n> [!ask] what did the buffaloes see that you left out?\n> from [[${ref}]]\n> ![[${ref}]]\n\nThey saw the trucks first. I only heard them.\n`;
    const [ask] = parseAsks(md, (src) => src === ref);
    expect(ask?.sourceRef).toBe(ref);
    expect(ask?.due).toBeUndefined();
    expect(ask?.callout).toEqual({ start: 2, end: 4 });
    expect(ask?.firstParagraph).toEqual({ start: 6, end: 6 });
    expect(ask?.answered).toBe(true);
  });

  test('an embed line before the from-line is not taken for the source', () => {
    const md = `> [!ask] q?\n> ![[${ref}]]\n> from [[${ref}]]\n`;
    expect(parseAsks(md)[0]?.sourceRef).toBe(ref);
  });
});

// The shape of a real Sitting: a Bank question, the owner's answer, then a
// Follow-up composed from that answer, then its answer. Both Asks are "about"
// the first answer block, by different routes.
describe('questionsAbout', () => {
  const SITTING = [
    '## Asked',
    '',
    '> [!ask] What makes repetition of our conditions hopeless or energizing?',
    '> from [[Bank/cinema#^b41440102-2]]',
    '',
    'When things occur, over and over, we cannot stop the train. ^hrit0q',
    '',
    '> [!ask] What is one condition you repeat that you wish you could stop doing?',
    '> from [[Sittings/2026-09-14#^hrit0q]]',
    '',
    'I think suffering from bipolar enhanced my connection with my bed. ^og5etj',
  ].join('\n');
  const asks = parseAsks(SITTING);
  const isSource = (ref: string) => ref === 'Sittings/2026-09-14#^hrit0q';

  test('the block carries the question it answers AND the one composed from it', () => {
    expect(questionsAbout(asks, 5, isSource)).toEqual([
      'What makes repetition of our conditions hopeless or energizing?',
      'What is one condition you repeat that you wish you could stop doing?',
    ]);
  });

  test('a later block carries only the question it answers', () => {
    expect(questionsAbout(asks, 10, () => false)).toEqual([
      'What is one condition you repeat that you wish you could stop doing?',
    ]);
  });

  test('a line outside every answer, and a Sitting with no Asks, carry nothing', () => {
    expect(questionsAbout(asks, 0, () => false)).toEqual([]);
    expect(questionsAbout(parseAsks('just prose, no asks'), 0, () => false)).toEqual([]);
  });

  test('a malformed Ask with no source is never matched by ref', () => {
    const noSource = parseAsks('> [!ask] a question with no from-line\n\nan answer');
    expect(questionsAbout(noSource, 99, () => true)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// "Every answer is linked at birth" (CONTEXT.md, Invariants). Untestable
// before 2026-09-16: the fake vault had no frontmatter write.

const MARKABLE = `---
about: "[[Blender]]"
---

## Asked

> [!ask] what did you make?
> from [[Bank/craft#^b1]]

I rigged a walk cycle and it fell over twice.

> [!ask] where should we pick up?
> from [[Bank/closing#^bm1]]

With the hips. That is where it broke.

> [!ask] what did we not touch today?
> from [[Bank/closing#^dr1]]

`;

const markVault = () =>
  fakeVault({
    'Sittings/2026-09-15.md': MARKABLE,
    'Domains/Blender.md': '---\ngathers: [blender]\n---\n\nI rig badly. ^r1\n',
    'me.md': '---\ntitle: me\n---\n\nThe self.\n',
    'Bank/craft.md': '---\nkind: bank\n---\n\n- what did you make? #register/episode ^b1\n',
    'Bank/closing.md':
      '---\nkind: bank\n---\n\n- where should we pick up? #register/intention #role/bookmark ^bm1\n- what did we not touch today? #register/general-event #role/door ^dr1\n',
  });

describe('marking an answer done', () => {
  const asksIn = (v: ReturnType<typeof markVault>) => parseAsks(v.text('Sittings/2026-09-15.md'));
  /** The answer block's ref, failing loudly if marking refused. */
  const mark = async (v: ReturnType<typeof markVault>, ask: Ask) => {
    const marked = await markAnswered(v.app, v.file('Sittings/2026-09-15.md'), ask);
    if (marked.kind !== 'ok') throw new Error(`refused: ${marked.reason}`);
    return marked.ref;
  };

  test('the answer gets a block id and its `answers` link', async () => {
    const v = markVault();
    const ref = await mark(v, asksIn(v)[0] as Ask);
    expect(ref.path).toBe('Sittings/2026-09-15');
    expect(ref.blockId).toBeDefined();
    expect(v.text('Sittings/2026-09-15.md')).toContain(`fell over twice. ^${ref.blockId}`);
    expect(v.frontmatter('Sittings/2026-09-15.md')['answers']).toEqual(['[[Bank/craft#^b1]]']);
  });

  test('the block id lands on the FIRST paragraph of the answer, the link anchor', async () => {
    const v = markVault();
    const ref = await mark(v, asksIn(v)[0] as Ask);
    const lines = v.text('Sittings/2026-09-15.md').split('\n');
    const marked = lines.findIndex((l) => l.endsWith(`^${ref.blockId}`));
    expect(lines[marked]).toContain('I rigged a walk cycle');
  });

  test('the source note is not written', async () => {
    const v = markVault();
    await mark(v, asksIn(v)[0] as Ask);
    expect(v.frontmatter('Bank/craft.md')).toEqual({ kind: 'bank' });
  });

  // Marking writes `answers` and nothing else. The Closing move a source may
  // call for is closing.ts's, run by the Interview: test/closing.test.ts holds
  // it, and test/interview.test.ts holds the chaining.
  test('marking a Bookmark writes no `next`: that is the Interview’s to run', async () => {
    const v = markVault();
    await mark(v, asksIn(v)[1] as Ask);
    expect(v.frontmatter('Domains/Blender.md')['next']).toBeUndefined();
  });

  test('marking twice writes the link once', async () => {
    const v = markVault();
    const first = await mark(v, asksIn(v)[0] as Ask);
    const again = await mark(v, asksIn(v)[0] as Ask);
    expect(again.blockId).toBe(first.blockId as string);
    expect(v.frontmatter('Sittings/2026-09-15.md')['answers']).toEqual(['[[Bank/craft#^b1]]']);
  });

  // The refusal is data, not a Notice: the caller is handed the line to say.
  test('an Ask with no answer under it refuses with a reason, and writes nothing', async () => {
    const v = markVault();
    const before = v.text('Sittings/2026-09-15.md');
    const marked = await markAnswered(v.app, v.file('Sittings/2026-09-15.md'), asksIn(v)[2] as Ask);
    expect(marked).toEqual({ kind: 'refused', reason: 'Nothing is written under this question yet. It stays open.' });
    expect(v.text('Sittings/2026-09-15.md')).toBe(before);
    expect(v.writes).toHaveLength(0);
  });

  test('an Ask with no source link is malformed, and writes nothing', async () => {
    const v = markVault();
    const [ask] = parseAsks('> [!ask] a question with no from-line\n\nan answer');
    const marked = await markAnswered(v.app, v.file('Sittings/2026-09-15.md'), ask as Ask);
    expect(marked).toEqual({ kind: 'refused', reason: 'This Ask has no source link; it is malformed.' });
    expect(v.writes).toHaveLength(0);
  });
});

// The register of a Bank question was copied onto the answering note as
// `registers` from 2026-09-18 to 2026-09-24. Nothing in the plugin read it;
// the question it came from still carries it.
test('marking writes no registers', async () => {
  const v = markVault();
  const SITTING = 'Sittings/2026-09-15.md';
  await markAnswered(v.app, v.file(SITTING), parseAsks(v.text(SITTING))[0] as Ask);
  expect(v.frontmatter(SITTING)['answers']).toBeDefined();
  expect(v.frontmatter(SITTING)['registers']).toBeUndefined();
});

// Said to be "not kept" though the id and the link were both written.
test('an answer that runs into a table is known by the id after the table', () => {
  const kept = (answer: string) => keptId(parseAsks(`> [!ask] q\n> from [[B#^1]]\n\n${answer}\n`, () => true)[0] as Ask);
  expect(kept('Things:\n| a | b |\n|---|---|\n| 1 | 2 | ^t1')).toBe('t1');
  expect(kept('Things: ^p1\n| a | b |\n|---|---|\n| 1 | 2 |')).toBe('p1');
  expect(kept('- one\n- two ^mine')).toBeNull();
});

describe('an answer whose id was made plain text by words typed behind it', () => {
  const note = (first: string, second: string): string => `> [!ask] which chair?\n> from [[Bank/lab#^b1]]\n\n${first}\n\n> [!ask] ${second}\n> from [[Bank/lab#^b1]]\n\nAnother. ^zzzzzz\n`;
  const was = { question: 'which chair?', sourceRef: 'Bank/lab#^b1' };
  test('is known by its Ask and the id in its words', () => {
    expect(askWithId(note('The green one. ^k1b2c3 and more', 'who phoned?'), 'k1b2c3', was)?.answer.start).toBe(2);
    expect(askWithId(note('The green one. ^k1b2c3and more', 'who phoned?'), 'k1b2c3', was)?.answer.start).toBe(2);
  });
  test('and not when the Ask is another one, the id is not there, or two answers have both', () => {
    expect(askWithId(note('The green one. ^k1b2c3 and more', 'who phoned?'), 'k1b2c3', { ...was, question: 'who phoned?' })).toBeNull();
    expect(askWithId(note('The green one.', 'who phoned?'), 'k1b2c3', was)).toBeNull();
    expect(askWithId(note('The green one. ^k1b2c3x', 'who phoned?'), 'k1b2c3', was)).toBeNull();
    expect(askWithId(note('One ^k1b2c3 more', 'which chair?').replace('Another. ^zzzzzz', 'Two ^k1b2c3 more'), 'k1b2c3', was)).toBeNull();
  });
  test('an id with a line of the same paragraph below it is none either', () => {
    const stands = (answer: string): boolean => { const text = note(answer, 'who phoned?'); return idStands(text, parseAsks(text)[0]!, 'k1b2c3'); };
    expect(['One. ^k1b2c3', 'One.\nTwo. ^k1b2c3', 'One. ^k1b2c3\n- a list', 'One. ^k1b2c3\n\nTwo.', 'One. ^k1b2c3\nTwo.', 'One. ^k1b2c3 two.'].map(stands)).toEqual([true, true, true, true, false, false]);
  });
});

test('whose id ends a line: the one of a kept answer, also below words that were put above it, and no other', () => {
  const v = fakeVault({ 'Sittings/a.md': '', 'Bank/lab.md': '- which? ^b1\n' });
  const ends = (answer: string, id = 'k1b2c3', answers = '[[Bank/lab#^b1]]'): boolean => {
    const text = `---\nanswers:\n  - "${answers}"\n---\n> [!ask] which?\n> from [[Bank/lab#^b1]]\n\n${answer}\n\n## Closing ^k1b2c3\n`;
    return endsKeptAnswer(v.app, v.file('Sittings/a.md'), text, text.split('\n').findIndex((l) => l.endsWith(`^${id}`)), id);
  };
  expect([ends('One. ^k1b2c3'), ends('Own. ^mine', 'mine'), ends('New.\n\nOne. ^k1b2c3'), ends('- one ^k1b2c3\n- two'), ends('One. ^k1b2c3\n-'), ends('New.\n- one ^k1b2c3'), ends('One. ^abcdef\n\nTwo. ^k1b2c3')]).toEqual([true, true, true, true, true, true, true]);
  expect([ends('One. ^k1b2c3', 'k1b2c3', '[[Bank/lab#^b2]]'), ends('One.'), ends('One. ^abcdef\n\nTwo. ^mine', 'mine'), ends('One.\n\nTwo. ^mine', 'mine'), ends('- one\n- two ^mine', 'mine')]).toEqual([false, false, false, false, false]);
});
