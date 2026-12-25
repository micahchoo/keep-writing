// An old text of the owner's, to be read again as if somebody else had written it. See docs/guide.md, "Read an old text
// again".
//
// What is on the page is the words alone: no name, no date, no links, no question above them. Those say "this is yours,
// you know it", and then nobody reads.
//
// Nothing is kept of what was read, and no text is due. Every note has the same chance, however long it is, and one that
// was open lately comes only when there is no other. Only the notes that chance chose are read from the disk.

import type { App, TFile } from 'obsidian';
import { askAt, parseAsks } from './asks';
import { lessIds, withoutIds } from './blocks';
import { namedDayIn, isCopyName, isTemplate } from './daily';
import { MIN_PROSE_WORDS, headingAbove, isFurniture, wordsIn } from './furniture';
import { answeredInVault } from './links';
import { openView } from './note-write';
import { fileFacts, inFolders, isDrawn, paragraphOf } from './paragraphs';
import type { Paragraph } from './paragraphs';
import { stripBlockDecoration, virtualId } from './refs';
import { isSitting } from './target';

export interface OldText {
  /** Its first paragraph, which a question about it cites. `passage` in it is all of the words, as they are in the note. */
  paragraph: Paragraph;
  /** The same words as they are read: a paragraph each, without the signs of Markdown. */
  page: string[];
  /** The day of the note, as 2026-03-01 or a part of it; null when nothing in the note says it. */
  day: string | null;
  /** The question it answered; empty when there was none. */
  question: string;
}

export interface Shelves {
  writingFolders: string[];
  sittingsFolder: string;
  bankFolder: string;
}

/** After three weeks a text is no longer known by heart. */
export const OLD_DAYS = 21;
const DAY_MS = 86_400_000;

/** A page ends at the paragraph with which it has this many words, or before one that would make it longer than the other. */
const PAGE_WORDS = 110;
const MOST_WORDS = 220;
/** Less than this is a remark, and is shown only when there is nothing longer. */
const FEW_WORDS = 25;

/** No work goes on longer than this without a break for whoever is typing. */
const SLICE_MS = 8;

const LETTER = '\\p{L}\\p{M}\\p{N}';
/** `*so*` and `_so_`, but not `2*3*4` or `a_name_here`. */
const between = (mark: string): RegExp => new RegExp(`(^|[^${LETTER}${mark}])${mark}([^\\s${mark}](?:[^${mark}]*[^\\s${mark}])?)${mark}(?![${LETTER}${mark}])`, 'gu');
const [STAR, UNDERLINE] = [between('\\*'), between('_')];

/** A sign behind a backslash means itself. It waits among characters that no text uses until the other signs are gone. */
const HELD = 0xe000;

/** What is in a comment, also over an empty line. Signs between back ticks count too: to hide a word too many is the smaller fault. */
export const COMMENT = /%%[\s\S]*?%%|<!--[\s\S]*?-->/g;

/** Pure: the words of a stretch of Markdown as a reader sees them on paper, a paragraph each. */
export function pageOf(markdown: string): string[] {
  const words = withoutIds(markdown)
    .replace(/\\([!-/:-@[-`{-~])/g, (_, sign: string) => String.fromCharCode(HELD + sign.charCodeAt(0)))
    // Before the cut into paragraphs: a comment can go on over an empty line.
    .replace(COMMENT, '');
  return words.split(/\n[ \t]*\n/).map((block) => block
    .replace(/!\[\[[^\]]*\]\]|!\[[^\]]*\]\([^)]*\)|\[\^[^\]]+\]/g, '')
    .replace(/\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g, (_, path: string, name?: string) => name ?? path.replace(/#\^.*$/, '').split(/[/#]/).at(-1) ?? '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<\/?[a-z][a-z0-9-]*(?:\s[^>]*)?\/?>/gi, '')
    .replace(/(\*\*|__|~~|==)(\S(?:[\s\S]*?\S)?)\1/g, '$2')
    .replace(STAR, '$1$2')
    .replace(UNDERLINE, '$1$2')
    .replace(/`+([^`]+)`+/g, '$1')
    .replace(/^(\s*)[-*+]\s+(?:\[.\]\s+)?/gm, '$1• ')
    .replace(/^\s*(?:#[^\s#]+\s*)+$/gm, '')
    .replace(/(^|\s)#(?=\p{L})/gu, '$1')
    .replace(/\\?[ \t]*$/gm, '')
    .replace(/[\ue021-\ue07e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - HELD))
    .trim()).filter(Boolean);
}

/** Pure: whether a note still has all the words of a text. */
export const holdsPassage = (text: string, passage: string): boolean => lessIds(text).includes(lessIds(passage));

/** The texts in one note. They are the same each time: a stretch of paragraphs that nothing else stands between, cut into pages. */
function textsIn(app: App, file: TFile, text: string, { sittingsFolder }: Shelves): { paragraph: Paragraph; words: number }[] {
  const cache = app.metadataCache.getFileCache(file);
  const lines = text.split('\n');
  const facts = fileFacts(app, file, sittingsFolder);
  const out: { paragraph: Paragraph; words: number }[] = [];
  let from = -1;
  let to = -1;
  let id = '';
  let words = 0;
  const end = (): void => {
    if (from >= 0) {
      const first = stripBlockDecoration(lines.slice(from, firstEnd + 1).join('\n'));
      const paragraph = paragraphOf(file, facts, { id: id || virtualId(first), line: from, text: first });
      out.push({ paragraph: { ...paragraph, passage: withoutIds(lines.slice(from, to + 1).join('\n')) }, words });
    }
    from = -1;
    words = 0;
  };
  let firstEnd = -1;
  for (const s of cache?.sections ?? []) {
    const [start, last] = [s.position.start.line, s.position.end.line];
    const raw = lines.slice(start, last + 1).join('\n');
    const isWords = (s.type === 'paragraph' || (s.type === 'list' && from >= 0)) && pageOf(raw).length > 0;
    if (!isWords) {
      end();
      continue;
    }
    const more = wordsIn(raw);
    if (words >= PAGE_WORDS || words + more > MOST_WORDS) end();
    if (from < 0) {
      // A caption or a list of books begins no text, and what stands below it may.
      if (s.type === 'list' || more < MIN_PROSE_WORDS || isFurniture(stripBlockDecoration(raw), headingAbove(cache, start))) continue;
      [from, firstEnd, id] = [start, last, s.id ?? ''];
    }
    to = last;
    words += more;
  }
  end();
  return out;
}

/**
 * Whether the note says that somebody else wrote it, or its owner wants it out of the way: a web clipper writes the address
 * of the page in `source`, and gives the tag `clippings`; Obsidian has a list of files that are left out of its search.
 */
export function isNotOwn(app: App, file: TFile): boolean {
  // Not in the published typings; asked for in case it goes.
  const { isUserIgnored } = app.metadataCache as { isUserIgnored?: (path: string) => boolean };
  if (isUserIgnored?.call(app.metadataCache, file.path)) return true;
  const cache = app.metadataCache.getFileCache(file);
  const { source, tags } = cache?.frontmatter ?? {};
  const has = (value: unknown, what: RegExp): boolean => (Array.isArray(value) ? value : [value]).some((v) => typeof v === 'string' && what.test(v.trim()));
  return has(source, /^(?:\[[^\]]*\]\()?<?https?:\/\//i) || has(tags, /(?:^|[\s,#])clippings?(?:$|[\s,/])/i) || !!cache?.tags?.some((t) => /^#clippings?(?:$|\/)/i.test(t.tag));
}

type Age = 'old' | 'new' | 'unknown';

/** How old a note is, by what it says itself. The time of the file is the day of the last sync on a new device, so it proves age and not youth. */
function ageOf(app: App, file: TFile, now: Date, dayOf: ((file: TFile) => string | null) | null): { age: Age; day: string | null } {
  const property: unknown = app.metadataCache.getFileCache(file)?.frontmatter?.['date'];
  const said = /^\d{4}(?:-\d{2}(?:-\d{2})?)?/.exec(typeof property === 'number' ? String(property) : typeof property === 'string' ? property.trim() : '')?.[0]
    ?? /\d{4}-\d{2}-\d{2}/.exec(file.basename)?.[0] ?? dayOf?.(file) ?? null;
  const at = said ? Date.parse(said) : NaN;
  const before = now.getTime() - OLD_DAYS * DAY_MS;
  if (said && !Number.isNaN(at)) return { age: at <= before ? 'old' : 'new', day: said };
  return { age: file.stat.mtime <= before ? 'old' : 'unknown', day: null };
}

/**
 * One old text by chance, or null when there is none. `seen` holds the keys of those that were shown since Obsidian was
 * opened: they come again only when all have been, and `last` not even then.
 */
export async function oldText(app: App, shelves: Shelves, seen: Set<string>, last: string | null = null, random: () => number = Math.random, now: Date = new Date()): Promise<OldText | null> {
  const found = await look(app, shelves, seen, random, now);
  if (found || seen.size === 0) return found;
  seen.clear();
  if (last) seen.add(last);
  return look(app, shelves, seen, random, now);
}

async function look(app: App, shelves: Shelves, seen: ReadonlySet<string>, random: () => number, now: Date): Promise<OldText | null> {
  const { writingFolders, sittingsFolder, bankFolder } = shelves;
  const answered = answeredInVault(app);
  const lately = new Set(app.workspace.getLastOpenFiles());
  const dayOfSitting = namedDayIn(app, sittingsFolder);
  const today = new Date(now).setHours(0, 0, 0, 0);
  // Asked for again only when those before had none: open lately; a remark; no day known.
  const later: { file: TFile; day: string | null; least: number }[][] = [[], [], []];
  let since = performance.now();
  const breathe = async (): Promise<void> => {
    if (performance.now() - since < SLICE_MS) return;
    await new Promise((resolve) => { window.setTimeout(resolve, 0); });
    since = performance.now();
  };

  const from = async (file: TFile, day: string | null, least: number): Promise<OldText | 'short' | null> => {
    // Gone in this moment, or not to be read: another one will do.
    const text = await app.vault.cachedRead(file).catch(() => '');
    const all = textsIn(app, file, text, shelves).filter(({ paragraph }) => !seen.has(paragraph.key) && !answered.has(paragraph.key) && !answered.has(`${file.path}#^${virtualId(paragraph.text)}`));
    const enough = all.filter((t) => t.words >= least);
    const pick = enough[Math.floor(random() * enough.length)];
    if (!pick) return all.length ? 'short' : null;
    const page = pageOf(pick.paragraph.passage ?? pick.paragraph.text);
    const paragraph: Paragraph = { ...pick.paragraph, page: page.join('\n\n') };
    return { paragraph, page, day, question: askAt(parseAsks(text), paragraph.line)?.question ?? '' };
  };

  const files = app.vault.getMarkdownFiles().filter((f) => inFolders(f, writingFolders) && !f.path.startsWith(`${bankFolder}/`));
  while (files.length) {
    await breathe();
    const at = Math.floor(random() * files.length);
    const file = files[at];
    const end = files.pop();
    if (!file || !end) break;
    if (at < files.length) files[at] = end;
    if (!isDrawn(app, file) || isTemplate(app, file.path) || isCopyName(file.basename) || isNotOwn(app, file) || openView(app, file)) continue;
    const { age, day } = ageOf(app, file, now, isSitting(file, sittingsFolder) ? dayOfSitting : null);
    if (age === 'new') continue;
    if (age === 'unknown') {
      if (file.stat.mtime < today) later[2]?.push({ file, day, least: 0 });
      continue;
    }
    if (lately.has(file.path)) {
      later[0]?.push({ file, day, least: FEW_WORDS });
      continue;
    }
    const got = await from(file, day, FEW_WORDS);
    if (got === 'short') later[1]?.push({ file, day, least: 0 });
    else if (got) return got;
  }
  for (const rest of later) {
    // They stand in the order of chance already.
    for (const { file, day, least } of rest) {
      await breathe();
      const got = await from(file, day, least);
      if (got === 'short') later[1]?.push({ file, day, least: 0 });
      else if (got) return got;
    }
  }
  return null;
}
