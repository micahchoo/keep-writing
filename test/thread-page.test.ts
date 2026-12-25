// What the page of a thread says between two days, and how much of a long answer it shows.

import { describe, expect, test } from 'bun:test';
import { questionShown } from '../src/own-words';
import { beginningOf, gapOf } from '../src/thread-page-modal';

test.each([
  ['2026-01-01', '2026-01-29', null], ['2026-01-01', '2026-01-31', '1 month later'], ['2025-01-10', '2025-03-02', '2 months later'], ['2025-01-01', '2026-01-01', '1 year later'],
  ['2025-09-01', '2026-11-11', '1 year and 2 months later'], ['2020-01-01', '2026-01-01', '6 years later'], ['2026-01-02', '2026-01-01', null],
])('from %s to %s: %p', (from, to, said) => { expect(gapOf(from, to)).toBe(said); });

describe('a long answer', () => {
  const words = (n: number) => ({ is: 'words' as const, text: Array(n).fill('w').join(' ') });
  test('one that is not much longer is shown whole', () => { expect(beginningOf([words(100), words(80)])).toHaveLength(2); });
  test('a longer one shows its first paragraphs, and never a part of one', () => { expect(beginningOf([words(100), words(50), words(100)])).toEqual([words(100), words(50)]); });
});

test('a comment in a question is not shown', () => {
  expect(['who is it? %%no%%', 'who <!-- no --> else?', '%%no%%'].map(questionShown)).toEqual(['who is it?', 'who else?', 'A question in a comment']);
});
