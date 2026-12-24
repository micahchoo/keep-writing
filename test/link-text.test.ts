// Links that are given another note to point to, where they stand in the text.

import { describe, expect, test } from 'bun:test';
import { blockOf, rewriteBodyLinks, rewriteLinks } from '../src/link-text';
import type { LinkAt } from '../src/link-text';

const toB = (link: LinkAt) => (link.path === 'A' && !link.code ? { path: 'My B (2)', sub: link.sub } : null);

describe('everything around the path stays', () => {
  test.each([
    ['[[A]]', '[[My B (2)]]'],
    ['![[A#^x1|w | x]]', '![[My B (2)#^x1|w | x]]'],
    ['| [[A#^x1\\|w]] | b |', '| [[My B (2)#^x1\\|w]] | b |'],
    ['[w [n] x](A.md#^x1 "t")', '[w [n] x](My%20B%20%282%29.md#^x1 "t")'],
    ['![](<A.md>)', '![](My%20B%20%282%29.md)'],
    ['[[AA]] [[a]] [x](https://e.org/A.md) [A] [[A', '[[AA]] [[a]] [x](https://e.org/A.md) [A] [[A'],
    ['`[[A]]` and ``a ` [[A]]`` and [[A]]', '`[[A]]` and ``a ` [[A]]`` and [[My B (2)]]'],
    ['```\n[[A]]\n```\n[[A]]', '```\n[[A]]\n```\n[[My B (2)]]'],
    ['> ~~~\n> [[A]]\n> ~~~\n> [[A]]', '> ~~~\n> [[A]]\n> ~~~\n> [[My B (2)]]'],
    ['---\r\n[[A]]', '---\r\n[[My B (2)]]'],
  ])('%j', (text, want) => {
    expect(rewriteBodyLinks(text, toB)).toBe(want);
  });

  test('in the properties: quotes and comments stay, and an apostrophe is written as that quote needs it', () => {
    const to = (link: LinkAt) => (link.path === "it's" ? { path: "that's", sub: link.sub } : null);
    expect(rewriteLinks("---\na: '[[it''s#^x]]' # why\nb: \"[[it's]]\"\n---\n[[it's]]", to)).toBe("---\na: '[[that''s#^x]]' # why\nb: \"[[that's]]\"\n---\n[[that's]]");
  });

  test('words to show are given only to a link that had none, with the bar a table needs', () => {
    const to = () => ({ path: 'B', sub: '#^x', alias: 'A' });
    expect(rewriteBodyLinks('[[A]] [[A|w]] ![[A]]\n| [[A]] | b |', to)).toBe('[[B#^x|A]] [[B#^x|w]] ![[B#^x]]\n| [[B#^x\\|A]] | b |');
  });
});

test('the id a link names', () => {
  expect(['#^x1', '#Head#^x1', '#Head', ''].map(blockOf)).toEqual(['x1', 'x1', null, null]);
});
