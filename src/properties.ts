// One property of a note, written without touching the rest of it.
//
// Obsidian's `processFrontMatter` reads the whole block and writes it back:
// every comment is lost, `'The shed'` loses its quotes, `[a, b]` becomes a
// list down the page. The properties are the person's as much as the prose is,
// so this splices the text instead. A splice can be wrong in more ways than a
// rewrite, so none is trusted: the result is parsed, and it must read as the
// old properties with that one property changed. If no splice does, or the
// properties could not be read to begin with, nothing is written.
//
// It is pure, so an id in the body and the link that names it can go into one
// `vault.process`: both are written or neither is.

import { getFrontMatterInfo, parseYaml } from 'obsidian';
import { Refused } from './refusal';

const UNREADABLE = 'The properties at the top of this note cannot be read, so nothing was written. Look for a missing quote or bracket, or a name used twice, then try again.';
const UNSAFE = 'The properties at the top of this note could not be changed without changing others, so nothing was written.';

interface Parts {
  /** The opening `---` line. */
  open: string;
  /** Whole lines, each with its line ending. */
  yaml: string;
  /** The closing `---` and everything after it. */
  rest: string;
  eol: string;
}

/**
 * Where the properties are is Obsidian's to say, so it is asked. A rule of our
 * own took `--- ` for a line of text and not for the end of the properties: a
 * second block went on top, and the person's properties became words in the
 * note (2026-12-22).
 */
function partsOf(text: string): Parts | null {
  const { exists, from, to } = getFrontMatterInfo(text);
  if (!exists) return null;
  const open = text.slice(0, from);
  return { open, yaml: text.slice(from, to), rest: text.slice(to), eol: open.endsWith('\r\n') ? '\r\n' : '\n' };
}

/** How many lines the properties take, both `---` lines counted. */
export function propertyLines(text: string): number {
  const parts = partsOf(text);
  return parts ? parts.yaml.split('\n').length + 1 : 0;
}

function parsed(yaml: string): Record<string, unknown> | null {
  let value: unknown;
  try {
    // As the index reads them: the line ending before the closing `---` is not part of the last value.
    value = parseYaml(yaml.replace(/\r?\n$/, ''));
  } catch {
    return null;
  }
  if (value === null || value === undefined) return {};
  return typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

/** The properties of a note as text. Refuses when they cannot be read. */
export function readProperties(text: string): Record<string, unknown> {
  const parts = partsOf(text);
  const properties = parts ? parsed(parts.yaml) : {};
  if (!properties) throw new Refused(UNREADABLE);
  return properties;
}

/** A property as a list, whatever shape it has: nothing is no items, one value is one. */
export function listOf(value: unknown): unknown[] {
  if (value === null || value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

/** Pure: the note with `item` added to a list property. */
export function appendToProperty(text: string, key: string, item: string): string {
  return withProperty(text, key, [...listOf(readProperties(text)[key]), item]);
}

/** What a property of ours can hold. */
export type PropertyValue = unknown[] | string | object;

/** Pure: the note with one property set, or taken away when `value` is undefined. */
export function withProperty(text: string, key: string, value: PropertyValue | undefined): string {
  const before = readProperties(text);
  if (same(before[key], value)) return text;
  const parts = partsOf(text);
  if (!parts) {
    const eol = /\r?\n/.exec(text)?.[0] ?? '\n';
    return `---${eol}${written(key, value, eol)}---${eol}${text}`;
  }
  const want: Record<string, unknown> = { ...before };
  if (value === undefined) delete want[key];
  else want[key] = value;
  for (const yaml of splices(parts, key, before[key], value)) {
    if (sameProperties(parsed(yaml), want)) return parts.open + yaml + parts.rest;
  }
  throw new Refused(UNSAFE);
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const sameProperties = (a: Record<string, unknown> | null, b: Record<string, unknown>): boolean =>
  !!a && Object.keys(a).length === Object.keys(b).length && Object.keys(b).every((k) => Object.hasOwn(a, k) && same(a[k], b[k]));

/** JSON is YAML, and a quoted string is never read as anything else. A date or an id needs no quotes, and tools that read notes expect a date without them. */
const scalar = (v: unknown): string => (typeof v === 'string' && /^(?:\d{4}-\d{2}-\d{2}|[a-z]+-\d+)$/.test(v) ? v : json(v));
/** Line ends that JSON leaves as they are and YAML or an editor does not. */
const json = (v: unknown): string => JSON.stringify(v).replace(/[\u007f-\u009f\u2028\u2029\ufeff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
const items = (value: unknown[], indent: string, eol: string): string => value.map((v) => `${indent}- ${scalar(v)}${eol}`).join('');

function written(key: string, value: PropertyValue | undefined, eol: string): string {
  if (value === undefined) return '';
  if (!Array.isArray(value)) return `${key}: ${scalar(value)}${eol}`;
  return value.length ? `${key}:${eol}${items(value, '  ', eol)}` : `${key}: []${eol}`;
}

/** Every way to write the change, the one that keeps most of the person's text first. */
function* splices({ yaml, eol }: Parts, key: string, old: unknown, value: PropertyValue | undefined): Generator<string> {
  const lines = yaml.match(/[^\n]*\n/g) ?? [];
  const named = new RegExp(`^(?:${key}|"${key}"|'${key}')[ \\t]*:(?=\\s)`);
  const from = lines.findIndex((l) => named.test(l));
  if (from < 0) {
    yield yaml + written(key, value, eol);
    yield written(key, value, eol) + yaml;
    return;
  }
  // The property runs to the next name. Blank lines and comments before that name belong to it, not to this.
  let to = from + 1;
  while (to < lines.length && /^(?:\s|#|-\s|[\]}])/.test(lines[to] ?? '')) to++;
  while (to > from + 1 && /^\s*(?:#.*)?$/.test((lines[to - 1] ?? '').trimEnd())) to--;
  const above = lines.slice(0, from).join('');
  const own = lines.slice(from, to).join('');
  const below = lines.slice(to).join('');

  const had = listOf(old);
  if (Array.isArray(value) && value.length > had.length && same(value.slice(0, had.length), had)) {
    const more = value.slice(had.length);
    const indent = /^([ \t]*)-\s/m.exec(lines.slice(from + 1, to).join(''))?.[1] ?? '  ';
    // One more line under the list, or under a name with nothing after it.
    yield above + own + items(more, indent, eol) + below;
    // `[a, b]`: before the bracket that closes it.
    const inline = more.map(json).join(', ');
    for (let at = own.lastIndexOf(']'); at >= 0; at = at > 0 ? own.lastIndexOf(']', at - 1) : -1) {
      const end = own.slice(0, at).trimEnd().length;
      for (const joint of had.length ? [', ', ' '] : ['']) yield above + own.slice(0, end) + joint + inline + own.slice(end) + below;
    }
    // One value: it moves down a line as it is and becomes the first item.
    const [name = ''] = named.exec(own) ?? [];
    yield above + name + eol + `  - ${own.slice(name.length).trimStart()}` + items(more, '  ', eol) + below;
  }
  if (Array.isArray(value) && value.length > 0 && value.length < had.length) {
    for (const less of withoutItems(own, had, value)) yield above + less + below;
  }
  yield above + written(key, value, eol) + below;
}

/** The text of a list with some of its items taken out, and the rest, with quotes and comments, as it was. */
function* withoutItems(own: string, had: unknown[], keep: unknown[]): Generator<string> {
  let next = 0;
  const goes = had.map((item) => {
    if (next < keep.length && same(item, keep[next])) {
      next++;
      return false;
    }
    return true;
  });
  if (next < keep.length) return;
  // One line for each item.
  let nth = 0;
  yield (own.match(/[^\n]*\n/g) ?? []).filter((line, i) => i === 0 || !/^\s*-\s/.test(line) || !goes[nth++]).join('');
  // `[a, "b"]`: from the end, so that what comes before stays where it is.
  const open = own.indexOf('[');
  const parts = [...own.slice(open + 1, own.lastIndexOf(']')).matchAll(/\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^,"'][^,]*)\s*(?:,|$)/g)].map((m) => m[0]);
  if (open < 0 || parts.length !== had.length) return;
  const left = parts.filter((_, i) => !goes[i]).join('');
  yield own.slice(0, open + 1) + (goes.at(-1) ? left.replace(/,\s*$/, '') : left).replace(goes[0] ? /^\s+/ : /^/, '') + own.slice(own.lastIndexOf(']'));
}
