// What a question to oneself is, and what is none.

import { describe, expect, test } from 'bun:test';
import { isOfMyself, ownQuestionsIn } from '../src/own-question';
import { A } from './corpus/own-questions-a';
import { B } from './corpus/own-questions-b';
import { C } from './corpus/own-questions-c';

describe('in a paragraph', () => {
  test.each(A)('%j', (text, own) => { expect(ownQuestionsIn(text)).toEqual(own); });
});

/** How often the rule is wrong, on lines that it was not made with. A change that makes it worse shows here; the numbers are in docs/guide.md. */
test.each([['B', B, 1, 14, 1], ['C', C, 0, 12, 4]] as const)('set %s: how many it misses, takes for one that is none, and shows among the first', (_, lines, missed, taken, first) => {
  const wrong = { missed: 0, taken: 0, first: 0 };
  for (const [text, own] of lines) {
    const got = ownQuestionsIn(text);
    wrong.missed += own.filter((q) => !got.includes(q)).length;
    const none = own.length ? [] : got;
    wrong.taken += none.length;
    wrong.first += none.filter(isOfMyself).length;
  }
  expect(wrong).toEqual({ missed, taken, first });
});

test('a letter in a note is written to somebody', () => {
  expect(ownQuestionsIn('Dear Anna, what do we do with the house?')).toEqual([]);
});

test('a page of three thousand marks takes no time', () => {
  const since = performance.now();
  ownQuestionsIn('Why ( “ \' [ ` $ is it so? '.repeat(3000));
  expect(performance.now() - since).toBeLessThan(400);
});

test('a sentence that only begins like an answer in another language is none', () => {
  for (const next of ['A friend told me it was the light.', 'Car broke down again.', 'A.']) expect([next, ownQuestionsIn(`Why did I stop drawing? ${next}`)]).toEqual([next, ['Why did I stop drawing?']]);
  for (const next of ['A: the light.', 'Because of the light.', 'Car je dormais.', 'No.']) expect([next, ownQuestionsIn(`Why did I stop drawing? ${next}`)]).toEqual([next, []]);
});
