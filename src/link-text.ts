// The internal links in a note's text, changed where they stand.
//
// Obsidian changes links when a FILE is renamed, never when text moves between
// notes, so graduation and its way back both do it themselves. Everything
// around the path stays: alias, embed mark, quotes, the bar that is escaped in
// a table.

import { getFrontMatterInfo } from 'obsidian';
import { markdownLines } from './markdown-lines';

export interface LinkAt {
  /** As written, spaces and all. Empty for a link to its own note. In a Markdown link, decoded. */
  path: string;
  /** `#^id`, `#heading` or nothing. */
  sub: string;
  alias: string | null;
  embed: boolean;
  markdown: boolean;
  /** In a code block or between back ticks: words about a link, not one. */
  code: boolean;
}

export interface LinkTo {
  path: string;
  sub: string;
  /** What is shown, for a link that had no words of its own. */
  alias?: string;
}

/** What a wikilink is made of: `!`, path, `#sub`, `|alias`. In a table the bar has a backslash. */
const WIKI = /(!?)\[\[([^\]|#\n\\]*)(#[^\]|\n\\]*)?(\\?\|(?:(?!\]\])[^\n])*)?\]\]/g;
const MARKDOWN = /(!?)(\[(?:[^[\]\n]|\[[^\]\n]*\])*\]\()(<[^>\n]+>|[^()\s<>]+(?:\([^()\s]*\)[^()\s]*)*)((?:\s+"[^"\n]*")?\))/g;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

const decoded = (text: string): string => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** Code between back ticks: it ends at as many as it began with. */
function spansIn(line: string): [number, number][] {
  const ticks = [...line.matchAll(/`+/g)];
  const out: [number, number][] = [];
  for (let i = 0; i < ticks.length; i++) {
    const open = ticks[i];
    const end = ticks.findIndex((t, j) => j > i && t[0].length === open?.[0].length);
    const close = ticks[end];
    if (!open || !close) continue;
    out.push([open.index, close.index + close[0].length]);
    i = end;
  }
  return out;
}

/** Where code is, as [from, to) pairs in order. */
function codeIn(text: string): [number, number][] {
  const out: [number, number][] = [];
  for (const { line, at, end, verbatim } of markdownLines(text)) {
    if (verbatim === 'fence' || verbatim === 'indented') out.push([at, end]);
    else out.push(...spansIn(line).map(([from, to]): [number, number] => [at + from, at + to]));
  }
  return out;
}

/** In a row of a table a bar ends the cell, so the bar of a link needs a backslash. */
function barAt(text: string, at: number): string {
  const from = text.lastIndexOf('\n', at - 1) + 1;
  const to = text.indexOf('\n', at);
  const line = text.slice(from, to < 0 ? undefined : to).replace(WIKI, '');
  return /(?:^|[^\\])\|/.test(line) ? '\\|' : '|';
}

function rewritePart(text: string, properties: boolean, to: (link: LinkAt) => LinkTo | null): string {
  let code: [number, number][] | null = null;
  const inCode = (at: number): boolean => (code ??= properties ? [] : codeIn(text)).some(([from, end]) => from <= at && at < end);
  const wiki = text.replace(WIKI, (whole, embed: string, path: string, sub: string | undefined, alias: string | undefined, at: number) => {
    // In YAML's single quotes an apostrophe is written twice.
    const single = properties && text[at - 1] === "'";
    const read = (t: string): string => (single ? t.replace(/''/g, "'") : t);
    const write = (t: string): string => (single ? t.replace(/'/g, "''") : t);
    const link = to({ path: read(path), sub: read(sub ?? ''), alias: alias ? read(alias.replace(/^\\?\|/, '')) : null, embed: !!embed, markdown: false, code: inCode(at) });
    if (!link) return whole;
    const shown = alias ?? (link.alias && !embed ? barAt(text, at) + write(link.alias) : '');
    return `${embed}[[${write(link.path)}${write(link.sub)}${shown}]]`;
  });
  if (properties) return wiki;
  code = null;
  return wiki.replace(MARKDOWN, (whole, embed: string, open: string, url: string, close: string, at: number) => {
    const bare = url.replace(/^<|>$/g, '');
    if (SCHEME.test(bare)) return whole;
    const hash = bare.indexOf('#');
    const path = decoded(hash < 0 ? bare : bare.slice(0, hash)).replace(/\.md$/, '');
    code ??= codeIn(wiki);
    const link = to({ path, sub: hash < 0 ? '' : decoded(bare.slice(hash)), alias: open.slice(1, -2), embed: !!embed, markdown: true, code: inCode(at) });
    if (!link) return whole;
    const address = `${link.path && `${link.path}.md`}${link.sub}`.replace(/%/g, '%25').replace(/ /g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29');
    return `${embed}${open}${address}${close}`;
  });
}

/** Pure: the text with each link `to` has an answer for put in its place, from the top down. */
export function rewriteLinks(text: string, to: (link: LinkAt) => LinkTo | null): string {
  const { contentStart } = getFrontMatterInfo(text);
  return rewritePart(text.slice(0, contentStart), true, to) + rewritePart(text.slice(contentStart), false, to);
}

/** Pure: the same for a stretch of a note's body, which can begin with a line of dashes. */
export function rewriteBodyLinks(text: string, to: (link: LinkAt) => LinkTo | null): string {
  return rewritePart(text, false, to);
}

/** Pure: the id a link names, or null when it names no block. */
export function blockOf(sub: string): string | null {
  return /#\^([A-Za-z0-9-]+)\s*$/.exec(sub)?.[1] ?? null;
}
