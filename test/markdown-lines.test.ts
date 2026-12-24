import { expect, test } from 'bun:test';
import { markdownLines } from '../src/markdown-lines';

// Each of these is what Obsidian 1.13 itself reads (ledger 0.11.0, r2/reader.mjs
// compares the two on random notes).

const F = '```';
/** The headings a note has, as `line:level`. */
const heads = (text: string) => markdownLines(text).flatMap((l, i) => (l.level ? [`${i}:${l.level}`] : [])).join(' ');

test.each([
  ['a code block', `${F}js\n# a\n${F}\n# b`, '3:1'],
  ['one in a list', `- a\n- ${F}js\n  # x\n  ${F}\n- b\n\n## H`, '6:2'],
  ['one in a list that is never closed', `- ${F}\n  # x\n\n## H`, '3:2'],
  ['one in a numbered list', `1. ${F}\n   x\n   ${F}\n## H`, '3:2'],
  ['one in a task', `- [ ] ${F}\n  # x\n  ${F}\n## H`, '3:2'],
  ['code on one line', `${F}x${F}\n## H`, '1:2'],
  ['one in a quote, never closed', `> ${F}\n> # x\n\n## H`, '3:2'],
  ['one in a callout, and the next line has no mark', `> [!note]\n> ${F}\n## H`, '2:2'],
  ['tildes around back ticks', `~~~\n${F}\n# a\n~~~\n# b`, '4:1'],
  ['a longer fence around a shorter', `${F}${F}\n${F}\n# a\n${F}${F}\n# b`, '4:1'],
  ['a line that looks like the end and has words', `${F}\n# a\n${F} x\n# b`, ''],
  ['an end that is set in too far', `${F}\n# a\n    ${F}\n# b`, ''],
  ['a comment', '%%\n# a\n\n# b\n%%\n# c', '5:1'],
  ['a comment on one line', '%% a %%\n# b', '1:1'],
  ['a formula', '$$\n# a\n$$\n# b', '3:1'],
  ['HTML to the empty line', '<div>\n# a\n\n# b\n</div>', '3:1'],
  ['an HTML comment', '<!-- a\n\n# b\n-->\n# c', '4:1'],
  ['a table with a fence in a cell', `| a | b |\n|---|---|\n| ${F} | 2 |\n\n# H`, '4:1'],
  ['one line under a table, underlined', '| a | b |\n|---|---|\n| 1 | 2 |\nTitle\n---', '3:2'],
  ['set in by one to four', ' ## a\n   ## b\n    ## c', '0:2 1:2'],
  ['in an item, and beside it', '- a\n\n  # b\n\n# c', '4:1'],
  ['in a quote', '> # a\n\n# b', '2:1'],
  ['underlined', 'zz\n\nTwo\n---\nx\n\nOne\n===', '2:2 6:1'],
  ['two lines underlined are no heading', 'zz\nmore\n===', ''],
  ['a tag, and hashes alone', '#tag\n\n##', '2:2'],
  ['Windows line endings', `- ${F}\r\n  x\r\n\r\n## H\r\n`, '3:2'],
])('headings: %s', (_, text, expected) => {
  expect(heads(text)).toBe(expected);
});

test('a block that is never closed is known as one', () => {
  const open = (text: string) => markdownLines(text).map((l) => (l.open ? 'o' : '.')).join('');
  expect(open(`a\n\n${F}\n# b\n\nc`)).toBe('..oooo');
  expect(open(`${F}\n# b\n${F}\nc`)).toBe('....');
  expect(open(`- ${F}\n  b\n\nc`)).toBe('....');
  expect(open('<div>\nc')).toBe('..');
});

test('the lines are the text, to the byte', () => {
  const text = `a\r\n${F}\nb\n\n`;
  expect(markdownLines(text).map((l) => text.slice(l.at, l.end)).join('')).toBe(text);
});
