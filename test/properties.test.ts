// One property is written, and every other byte of the note is the person's.
// Obsidian's own processFrontMatter reads the whole block and writes it again:
// comments go, quotes and lists change shape.

import { describe, expect, test } from 'bun:test';
import { appendToProperty, readProperties, withProperty } from '../src/properties';

const NEW = '[[Bank/lab#^b1]]';
const BODY = '\nThe shed. # not a comment\n\n---\n\nanswers: no\n';
const add = (yaml: string, eol = '\n') => appendToProperty(`---${eol}${yaml}---${eol}${BODY}`, 'answers', NEW);
/** What is left once the lines `add` put in are taken out again. */
const without = (text: string, ...lines: string[]) => lines.reduce((t, l) => {
  expect(t.split(l)).toHaveLength(2);
  return t.replace(l, '');
}, text);
const ITEM = `  - "${NEW}"\n`;

describe('a link added to the properties', () => {
  test('comments, quotes, order, blank lines and lists stay as they were', () => {
    const yaml = '# what this note is for\ntags: [shed, "keys"]   # two of them\ntitle: \'The shed\'\n\nmood:    quiet\nwhen: 2026-03-01\nn: 007\nempty:\n# the end\n';
    expect(without(add(yaml), `answers:\n${ITEM}`)).toBe(`---\n${yaml}---\n${BODY}`);
  });

  test('a list of links gains one item, in the list\'s own indentation', () => {
    for (const indent of ['', '  ', '    ']) {
      const yaml = `answers: # why\n${indent}- "[[a]]" # first\n${indent}- '[[b]]'\n${indent}# last\n# about mood\nmood: quiet\n`;
      expect(without(add(yaml), `${indent}- "${NEW}"\n`)).toBe(`---\n${yaml}---\n${BODY}`);
    }
  });

  test.each([
    ['answers: ["[[a]]", "[[b]]"] # ] why\n', `, "${NEW}"`],
    ['answers: [ "[[a]]" ]\n', `, "${NEW}"`],
    ['answers: []\n', `"${NEW}"`],
    ['answers: [\n  "[[a]]",\n  "[[b]]"\n]\nmood: quiet\n', `, "${NEW}"`],
    ['answers: [[a]]\n', `, "${NEW}"`],
    ['answers:\nmood: quiet\n', ITEM],
    ['answers: # none yet\nmood: quiet\n', ITEM],
    ['"answers":\n  - "[[a]]"\n', ITEM],
  ])('%j gains only the link', (yaml, added) => {
    expect(without(add(yaml), added)).toBe(`---\n${yaml}---\n${BODY}`);
  });

  test('a single link becomes a list and keeps its own words and comment', () => {
    expect(add('a: 1\nanswers: \'[[a]]\' # why\nb: 2\n')).toBe(`---\na: 1\nanswers:\n  - '[[a]]' # why\n${ITEM}b: 2\n---\n${BODY}`);
  });

  test('a note with no properties gains them, and its words do not change', () => {
    for (const body of ['The shed.\n', '', '\n\nThe shed.', '--- \nnot properties\n---\n', '---\nnever closed\n']) {
      expect(appendToProperty(body, 'answers', NEW)).toBe(`---\nanswers:\n${ITEM}---\n${body}`);
    }
    expect(appendToProperty('---\n---\nThe shed.', 'answers', NEW)).toBe(`---\nanswers:\n${ITEM}---\nThe shed.`);
  });

  test('CRLF stays CRLF', () => {
    const crlf = (t: string) => t.replace(/\n/g, '\r\n');
    const note = crlf(`---\n# why\ntitle: 'x'\nanswers:\n  - "[[a]]"\nmood: quiet\n---\nThe shed.\n`);
    expect(without(appendToProperty(note, 'answers', NEW), crlf(ITEM))).toBe(note);
    expect(appendToProperty('The shed.\r\n', 'answers', NEW)).toBe(crlf(`---\nanswers:\n${ITEM}---\nThe shed.\n`));
  });

  test('a closing line with spaces or tabs after it closes, as it does for Obsidian; an opening line with them does not open', () => {
    for (const end of ['--- ', '---\t', '---  \t', '--- \r']) {
      const note = `---\ntitle: x # why\n${end}\nThe shed.\n`;
      expect(without(appendToProperty(note, 'answers', NEW), `answers:\n${ITEM}`)).toBe(note);
    }
    expect(readProperties('---\ntitle: x\n--- ')).toEqual({ title: 'x' });
    expect(readProperties('--- \ntitle: x\n---\n')).toEqual({});
  });

  test('words that keep the empty lines after them keep as many: the link goes in above', () => {
    expect(add('t: 1\na: |+\n  one\n\n')).toBe(`---\nanswers:\n${ITEM}t: 1\na: |+\n  one\n\n---\n${BODY}`);
  });

  test('text that only looks like the property is left alone', () => {
    const yaml = 'note: |\n  answers: inside words\n  # not a comment\nmore:\n  answers: nested\n';
    expect(without(add(yaml), `answers:\n${ITEM}`)).toBe(`---\n${yaml}---\n${BODY}`);
  });
});

describe('properties that cannot be read', () => {
  test.each(['title: "The shed\ntags: [a\n', 'a: 1\na: 2\n', 'a:\n\t- 1\n', 'just words\n', '- a\n- b\n', 'title: a: b\n'])('%j: nothing is written, in plain words', (yaml) => {
    expect(() => add(yaml)).toThrow('cannot be read');
    expect(() => readProperties(`---\n${yaml}---\n`)).toThrow('cannot be read');
  });
});

describe('one property set or taken away', () => {
  const note = '---\n# top\na: \'1\'\nplace: # mine\n  - x\n\n# about b\nb: [2]\n---\nbody';
  test('set', () => {
    expect(withProperty(note, 'place', ['y', 'z'])).toBe('---\n# top\na: \'1\'\nplace:\n  - "y"\n  - "z"\n\n# about b\nb: [2]\n---\nbody');
  });
  test('taken away', () => {
    expect(withProperty(note, 'place', undefined)).toBe('---\n# top\na: \'1\'\n\n# about b\nb: [2]\n---\nbody');
    expect(withProperty('no properties', 'place', undefined)).toBe('no properties');
  });
  test('words come back exactly, whatever is in them', () => {
    for (const words of ['her "hands" on it', "it's: # not - yaml", '\\ back', '---', 'माझी आई', '🔑 [[x|y]]', ' spaces ', 'null', '12', '%&*!|>@`', '\u2028']) {
      const text = withProperty('---\na: 1\n---\nx', 'place', [words]);
      expect(readProperties(text)['place']).toEqual([words]);
      expect(readProperties(text)['a']).toBe(1);
    }
  });
  test('the same value changes nothing', () => {
    expect(withProperty(note, 'place', ['x'])).toBe(note);
  });
});

describe('items taken out of a list', () => {
  test.each([
    ["a:\n  - 'x' # one\n  - y\n  # about z\n  - \"z\"\n", ['x', 'z'], "a:\n  - 'x' # one\n  # about z\n  - \"z\"\n"],
    ["a: ['x', y, \"z, w\"] # all\n", ['x', 'z, w'], "a: ['x', \"z, w\"] # all\n"],
    ["a: ['x', y, z]\n", ['x'], "a: ['x']\n"],
    ["a:\n- x\n- x\n- y\n", ['x', 'y'], 'a:\n- x\n- y\n'],
  ])('%j keeps the text of the others', (yaml, keep, want) => {
    expect(withProperty(`---\n${yaml}b: 1\n---\n`, 'a', keep)).toBe(`---\n${want}b: 1\n---\n`);
  });
});

test('an object goes on one line and reads the same, whatever is in it', () => {
  const value = { was: "---\na: 'x' # y\n---\n", odd: 'a\u2028b\u0085c\ufeff नदी 🌊 "q" \\ : #', list: [{ n: 0, ok: null }] };
  const text = withProperty('---\nb: 1\n---\nx', 'r', value);
  expect(text.split('\n')).toHaveLength(5);
  expect(readProperties(text)['r']).toEqual(value);
  expect(withProperty(text, 'r', undefined)).toBe('---\nb: 1\n---\nx');
});
