// What Obsidian takes each line of a note for: words, a heading, or a line of
// code, of HTML, of a comment or of a formula, where nothing is a heading.
//
// Read from the text, because it is asked inside the change that writes a note,
// and of an answer that is no note at all; Obsidian's index lags behind both.
// It follows CommonMark where Obsidian does. replay/0.11.0/r2/reader.mjs in the
// ledger compares it with Obsidian's own reader on random notes: a rule here is
// one that failed there without it.
//
// Pure: text in, lines out.

export interface MarkdownLine {
  line: string;
  at: number;
  /** Where the next line starts. */
  end: number;
  /** In a block that is not read as Markdown: which one. */
  verbatim: 'fence' | 'indented' | 'html' | 'comment' | 'math' | null;
  /** That block is never closed, so it runs to the end of the note. */
  open: boolean;
  /** 1 to 6 for a heading of the note itself, 0 for any other line. One in a list or a quote is not a heading of the note. */
  level: number;
  /** Whether it is the line under a heading's words, which are one line higher. */
  under: boolean;
}

type Verbatim = NonNullable<MarkdownLine['verbatim']>;
/** Something that holds blocks: a quote, or an item whose lines are set in by `indent`. */
type Container = { quote: true } | { quote: false; indent: number; empty: boolean; note?: true };
type Leaf = { is: 'words'; since: number; table?: true } | { is: Verbatim; since: number; ends: (rest: string) => boolean } | null;

const HTML_BLOCK = /^<\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|meta|nav|noframes|ol|optgroup|option|p|param|pre|section|source|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:\s|\/?>|$)/i;
const HTML_TAG = /^(?:<[A-Za-z][A-Za-z0-9-]*(?:\s+[A-Za-z_:][\w.:-]*(?:\s*=\s*(?:[^\s"'=<>`]+|'[^']*'|"[^"]*"))?)*\s*\/?>|<\/[A-Za-z][A-Za-z0-9-]*\s*>)\s*$/;
const ITEM = /^([-+*]|\d{1,9}[.)])(\s+|$)/;
/** An ordered list that begins in the middle of words has to begin with 1. */
const LATER_ITEM = /^\s*(?!1[.)])\d/;
const COLUMNS = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
const RULE = /^(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/;

/** Spaces for the tabs before the first word, as wide as they are where the line has come to. */
function untabbed(rest: string, column: number): string {
  const blank = /^[ \t]*/.exec(rest)?.[0] ?? '';
  if (!blank.includes('\t')) return rest;
  let width = 0;
  for (const c of blank) width += c === '\t' ? 4 - ((column + width) % 4) : 1;
  return ' '.repeat(width) + rest.slice(blank.length);
}

const opensComment = (bare: string): boolean => bare.startsWith('%%') && !bare.slice(2).includes('%%');
const NOTE = /^\[\^[^\]\s]+\]:\s*/;
const DEFINITION = /^\[[^\]^][^\]]*\]:\s*\S+\s*$/;
const isBlank = (rest: string): boolean => !rest.trim();
const indentOf = (rest: string): number => rest.search(/[^ ]|$/);

/**
 * Whether a line right under one of a list, or of a quote, begins something
 * that ends the list or the quote. Any other line there is a part of it,
 * though it is not set in and has no mark.
 */
const leavesItem = (rest: string): boolean => {
  const bare = rest.trim();
  return indentOf(rest) < 4 && (/^#{1,6}(?:\s|$)/.test(bare) || /^`{3,}[^`]*$|^~{3}/.test(bare) || RULE.test(bare) || ITEM.test(bare) || opensComment(bare));
};
const leavesQuote = (rest: string): boolean => indentOf(rest) > 3 || (leavesItem(rest) && !LATER_ITEM.test(rest)) || !!verbatimFrom(rest.trim(), true);

/** The end of a block that begins with this line, or null when none that is verbatim does. */
function verbatimFrom(text: string, afterWords: boolean): { is: Verbatim; ends: (rest: string) => boolean; done: boolean } | null {
  const fence = /^(`{3,})[^`]*$|^(~{3,})/.exec(text);
  const mark = fence?.[1] ?? fence?.[2];
  if (mark) return { is: 'fence', done: false, ends: (rest) => indentOf(rest) < 4 && rest.trim().length >= mark.length && rest.trim().replaceAll(mark.charAt(0), '') === '' };
  const pair = /^(\$\$|%%)/.exec(text)?.[1];
  if (pair) return text.slice(2).includes(pair) ? null : { is: pair === '%%' ? 'comment' : 'math', done: false, ends: (rest) => (pair === '%%' ? rest.includes(pair) : rest.trimEnd().endsWith(pair)) };
  const ends = /^<(?:script|pre|style)(?:\s|>|$)/i.test(text) ? /<\/(?:script|pre|style)>/i
    : text.startsWith('<!--') ? /-->/
      : text.startsWith('<?') ? /\?>/
        : /^<![A-Za-z]/.test(text) ? />/
          : text.startsWith('<![CDATA[') ? /\]\]>/ : null;
  if (ends) return { is: 'html', done: ends.test(text), ends: (rest) => ends.test(rest) };
  if (HTML_BLOCK.test(text) || (!afterWords && HTML_TAG.test(text))) return { is: 'html', done: false, ends: isBlank };
  return null;
}

export function markdownLines(text: string): MarkdownLine[] {
  const out: MarkdownLine[] = [];
  let containers: Container[] = [];
  let leaf: Leaf = null;
  let at = 0;
  let afterBlank = true;
  /** How deep the block is that began on the line above, when that can be the words of a heading. */
  let fresh: number | null = null;
  for (const line of text.split('\n')) {
    const read: MarkdownLine = { line, at, end: Math.min(at + line.length + 1, text.length), verbatim: null, open: false, level: 0, under: false };
    at += line.length + 1;
    out.push(read);

    let column = 0;
    let rest = untabbed(line.replace(/\r$/, ''), 0);
    const skip = (n: number): void => {
      column += n;
      rest = untabbed(rest.slice(n), column);
    };
    // The containers this line goes on in.
    let inside = 0;
    /** How deep the line would be if the quote it runs on in without a mark had ended. */
    let loose: number | null = null;
    for (const c of containers) {
      if (c.quote) {
        if (indentOf(rest) < 4 && rest.trimStart().startsWith('>')) {
          skip(indentOf(rest) + 1);
          if (rest.startsWith(' ')) skip(1);
        } else if (afterBlank || isBlank(rest) || leavesQuote(rest)) {
          break;
        } else {
          loose ??= inside;
        }
      } else if (isBlank(rest)) {
        if (c.empty) break;
      } else {
        if (indentOf(rest) < c.indent) {
          if (afterBlank || (c.note ? leavesQuote(rest) && !opensComment(rest.trim()) : leavesItem(rest) && !(c.empty && indentOf(rest) > 0))) break;
          if (c.note) loose ??= inside;
        }
        skip(Math.min(c.indent, indentOf(rest)));
      }
      inside++;
    }
    const all = inside === containers.length;
    afterBlank = !line.trim();
    // A line of dashes under one line that began a block: whatever that line was, it is a heading.
    const underline = /^ {0,3}(=+|-+)\s*$/.exec(rest)?.[1];
    const above = out.at(-2);
    if (underline && above && fresh === (loose ?? inside)) {
      containers = containers.slice(0, fresh);
      above.verbatim = null;
      if (fresh === 0) {
        above.level = underline.startsWith('=') ? 1 : 2;
        read.under = true;
      }
      leaf = null;
      fresh = null;
      continue;
    }
    const isSecond = fresh !== null;
    fresh = null;
    // A table ends at the first line that is no row of it.
    if (leaf?.is === 'words' && leaf.table && !rest.includes('|')) leaf = null;
    if (all && leaf && leaf.is !== 'words') {
      const { is, ends } = leaf;
      if (is === 'indented') {
        if (isBlank(rest) || indentOf(rest) >= 4) { read.verbatim = is; continue; }
        leaf = null;
      } else {
        const ended = ends(rest);
        if (ended && is === 'comment' && rest.slice(rest.indexOf('%%') + 2).trim()) {
          // Words after the end of a comment are words again.
          leaf = { is: 'words', since: out.length - 1 };
          fresh = containers.length;
          continue;
        }
        if (!(ended && is === 'html' && isBlank(rest))) read.verbatim = is;
        if (ended) leaf = null;
        if (loose !== null) fresh = loose;
        continue;
      }
    }
    const words: Leaf = leaf?.is === 'words' ? leaf : null;
    leaf = null;
    if (isBlank(rest)) {
      containers = containers.slice(0, inside);
      continue;
    }

    // What begins on it.
    let begun = false;
    let defined = false;
    /** How deep a definition or a note begins: its first line can be the words of a heading. */
    let noted: number | null = null;
    const begin = (): void => {
      if (!begun) containers = containers.slice(0, inside);
      begun = true;
    };
    for (;;) {
      const indent = indentOf(rest);
      const goesOn = !begun && words !== null;
      if (indent > 3) {
        if (goesOn && all) break;
        begin();
        leaf = { is: 'indented', since: out.length - 1, ends: () => false };
        read.verbatim = 'indented';
        break;
      }
      const bare = rest.trim();
      if (bare.startsWith('>')) {
        begin();
        skip(indent + 1);
        if (rest.startsWith(' ')) skip(1);
        containers.push({ quote: true });
        if (isBlank(rest)) break;
        continue;
      }
      const hashes = /^(#{1,6})(?:\s|$)/.exec(bare)?.[1];
      if (hashes) {
        begin();
        if (containers.length === 0) read.level = hashes.length;
        break;
      }
      const verbatim = verbatimFrom(rest.slice(indent), goesOn);
      if (verbatim) {
        begin();
        read.verbatim = verbatim.is;
        if (verbatim.is === 'html') fresh = containers.length;
        if (!verbatim.done) leaf = { is: verbatim.is, since: out.length - 1, ends: verbatim.ends };
        break;
      }
      if (RULE.test(bare)) { begin(); break; }
      const note = NOTE.exec(bare)?.[0];
      if (note && !goesOn) {
        begin();
        noted ??= containers.length;
        containers.push({ quote: false, indent: 4, empty: false, note: true });
        skip(indent + note.length);
        if (isBlank(rest)) break;
        continue;
      }
      if (DEFINITION.test(bare) && !goesOn) { begin(); defined = true; noted ??= containers.length; break; }
      const item = ITEM.exec(rest.slice(indent));
      const [, marker = '', gap = ''] = item ?? [];
      const first = item ? rest.slice(indent + marker.length + gap.length) : '';
      if (item && !(goesOn && all && LATER_ITEM.test(marker))) {
        begin();
        const spaces = !first || gap.length > 4 ? 1 : gap.length;
        containers.push({ quote: false, indent: indent + marker.length + spaces, empty: !first });
        skip(indent + marker.length + spaces);
        if (!first) break;
        continue;
      }
      break;
    }
    if (noted !== null) fresh = noted;
    if (read.level || read.verbatim || leaf || defined || (begun && isBlank(rest))) continue;
    if (words && !begun) {
      leaf = words;
      if (isSecond && rest.includes('|') && above?.line.includes('|') && COLUMNS.test(rest)) leaf.table = true;
      if (loose !== null) fresh = loose;
      continue;
    }
    if (!begun) containers = containers.slice(0, inside);
    if (!RULE.test(rest.trim())) {
      leaf = { is: 'words', since: out.length - 1 };
      fresh = noted ?? loose ?? containers.length;
    }
    for (const c of containers) if (!c.quote) c.empty = false;
  }
  const last: Leaf = leaf;
  if (last && last.is !== 'words' && last.is !== 'indented' && !(last.is === 'html' && last.ends(''))) {
    for (const l of out.slice(last.since)) l.open = true;
  }
  return out;
}
