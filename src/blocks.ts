// The one permitted body edit: append ` ^id` to the last line of an ANSWER's
// first paragraph. Never changes an existing character. A source is never
// written: it is addressed by the id it carries, or by a virtual one.
//
// One writer. There were two until 2026-09-21: `ensureBlockId(app, file, line)`
// carried the tests and had no caller; `ensureSourceBlockId` shipped and had
// none. The tests measured the twin that did not ship.

import type { App, CachedMetadata } from 'obsidian';
import { carriedEnd, writeNote } from './note-write';
import { markdownLines } from './markdown-lines';
import { Refused } from './refusal';
import { isVirtual, newBlockId, paragraphTexts, refOf, stripBlockDecoration, virtualId } from './refs';
import type { Ref } from './refs';
import type { Paragraph as SourceParagraph } from './paragraphs';

type Source = Pick<SourceParagraph, 'file' | 'ref' | 'text' | 'selectionSnapshot'>;

/** Where a source is now, checked against what was offered. Throws when it changed. */
interface Located {
  content: string;
  lines: string[];
  cache: CachedMetadata | null;
  para: BlockSpan;
  raw: string;
  /** The id the block already carries in the note. */
  present?: string;
}

/** For an answer: said when the note is not as it was when the owner pressed. */
export const NOTE_CHANGED = 'The note changed at that moment, so the answer is not kept. Try again.';

/** A line that no paragraph goes on from: an empty one, a heading, the end of the properties. */
const ENDS_A_BLOCK = /^\s*$|^ {0,3}#{1,6}(\s|$)|^---\s*$/;

const changed = () => new NotAParagraph('The paragraph changed or is ambiguous. Select it again.');

/** Where an answer's first paragraph starts in this text, or null when it is not there as it was. */
export type FindAnswer = (content: string) => number | null;

/** A line that ends the paragraph above it without a blank line between. */
export const STARTS_A_BLOCK = /^\s*(?:[-*+]\s|\d+[.)]\s|>|#{1,6}\s|```|~~~|\*\*\*|___|\$\$|<[a-z!/?]|%%|\|)/i;

/** Behind the last word of a block, or on a line of its own below one. `10 m ^2` is no id: nobody calls a block by one or two figures. */
const ID_OF_A_BLOCK = new RegExp(`(?:^|\\s+)\\^(?!\\d{1,2}(?![A-Za-z0-9-]))[A-Za-z0-9-]+[ \\t]*(?=$|\\n[ \\t]*(?:\\n|$)|\\n${STARTS_A_BLOCK.source.slice(1)})`, 'gi');

/** Pure: a stretch of a note as it is quoted: the words as they are, less the block ids. In code or in a formula there are none. */
export function withoutIds(text: string): string {
  const plain = text.replace(/\r/g, '');
  const code = markdownLines(plain).filter((l) => l.verbatim);
  return plain.replace(ID_OF_A_BLOCK, (id: string, at: number) => {
    const sign = at + id.indexOf('^');
    return code.some((l) => l.at <= sign && sign < l.end) ? id : '';
  }).trimEnd();
}

/** Pure: the same for a comparison. A stretch by itself can be code where it was none in its note, and the other way about. */
export const lessIds = (text: string): string => text.replace(/\r/g, '').replace(ID_OF_A_BLOCK, '').trimEnd();

/** The id that stands alone below a paragraph. Obsidian takes it for the paragraph's, and says that the paragraph ends above it. */
function idBelow(lines: string[], end: number): string | undefined {
  let at = end + 1;
  while (at < lines.length && !lines[at]?.trim()) at++;
  return /^\^([A-Za-z0-9-]+)\s*$/.exec(lines[at] ?? '')?.[1];
}

/**
 * Find the block a source names — by its id, or by its unique words — and check it has not changed.
 * An ANSWER is found by `find`, from the Ask it is under, so its words may be anywhere else too: a
 * short answer usually is ("Tea", under one question and inside another's answer).
 */
async function locate(app: App, source: Source, find?: FindAnswer): Promise<Located> {
  const moved = () => (find ? new NotAParagraph(NOTE_CHANGED) : changed());
  const content = await app.vault.cachedRead(source.file);
  const cache = app.metadataCache.getFileCache(source.file);
  const lines = content.split('\n');
  const snapshot = source.selectionSnapshot;
  const needle = snapshot?.selected ?? source.text;
  // IDs disambiguate drawn blocks. Unanchored selections require unique text.
  let para: BlockSpan | null;
  if (find) {
    const at = find(content);
    para = at === null ? null : blockAt(cache, at);
    if (at !== null && para && para.start < at && /^(callout|blockquote)$/.test(para.type)) throw new NotAParagraph(NO_GAP);
    if (!para || para.start !== at) throw moved();
    // An ATX heading ends an answer, so a heading here is words underlined by the next line.
    if (para.type === 'heading') throw new NotAParagraph(UNDERLINED);
    if (!ID_INLINE_TYPES.has(para.type)) throw new NotAParagraph(NO_PLACE_FOR_A_LINK);
  } else if (source.ref.blockId) {
    const block = cache?.blocks?.[source.ref.blockId];
    para = block ? blockAt(cache, block.position.start.line) : null;
  } else {
    const at = content.indexOf(needle);
    if (at < 0 || content.indexOf(needle, at + 1) >= 0) throw changed();
    para = blockAt(cache, content.slice(0, at).split('\n').length - 1);
  }
  if (!para || !ID_INLINE_TYPES.has(para.type)) throw changed();
  const raw = lines.slice(para.start, para.end + 1).join('\n');
  const matches = snapshot?.anchorFirst ? needle.startsWith(raw.trim()) : raw.includes(needle);
  if (snapshot ? !matches : stripBlockDecoration(raw) !== source.text) throw moved();
  if (snapshot?.block !== undefined && !snapshot.anchorFirst && stripBlockDecoration(raw) !== stripBlockDecoration(snapshot.block)) throw changed();
  // A stale range must not split a paragraph that has moved or grown.
  // For an answer, a list or a quote may follow with no blank line, when the
  // cache and the text both say a new block starts there.
  const below = para.end + 1;
  if (para.type === 'paragraph' && find && lines[below]?.trim()) {
    if (!cache?.sections?.some((s) => s.position.start.line === below)) throw moved();
    if (!STARTS_A_BLOCK.test(lines[below] ?? '')) throw new NotAParagraph(NO_GAP_BELOW);
  } else if (para.type === 'paragraph' && !find) {
    // The same for a source, and also above it: code, or a line across the page.
    const { sections } = cache ?? {};
    const isFreeAbove = para.start === 0 || ENDS_A_BLOCK.test(lines[para.start - 1] ?? '') || sections?.some((s) => s.type !== 'paragraph' && s.position.end.line === para.start - 1);
    const isFreeBelow = !lines[below]?.trim() || (STARTS_A_BLOCK.test(lines[below] ?? '') && sections?.some((s) => s.position.start.line === below));
    if (!isFreeAbove || !isFreeBelow) throw changed();
  }
  const present = /\s\^([A-Za-z0-9-]+)\s*$/.exec(raw)?.[1] ?? (!find && para.id && idBelow(lines, para.end) === para.id ? para.id : undefined);
  if (source.ref.blockId && present !== source.ref.blockId) throw changed();
  return present ? { content, lines, cache, para, raw, present } : { content, lines, cache, para, raw };
}

/**
 * The address a SOURCE is cited by, and the words to paste under the Ask when
 * the note cannot transclude it. Writes nothing: the id the block carries, or
 * else its virtual id (refs.ts#virtualId). A source must be where it was
 * offered, with the words it was offered with, or this refuses.
 *
 * Until 2026-09-29 a source without an id was given one here, written into the
 * owner's prose. Most owners have no ids and want none written.
 */
export async function addressSource(app: App, source: Source): Promise<{ ref: Ref; text: string }> {
  const wanted = source.ref.blockId;
  const cache = app.metadataCache.getFileCache(source.file);
  if (wanted && isVirtual(cache, wanted)) {
    const block = (await paragraphTexts(app, source.file)).find((b) => b.id === wanted);
    if (!block) throw changed();
    return { ref: refOf(source.file, wanted), text: block.text };
  }
  const { raw, present } = await locate(app, source);
  const text = stripBlockDecoration(raw);
  return { ref: refOf(source.file, present ?? virtualId(text)), text };
}

/** The line at whose end `ensureSourceBlockId` would write an id for an answer; null when it has one, or cannot carry one. */
export async function idLineOf(app: App, source: Source, find: FindAnswer): Promise<number | null> {
  try {
    const { para, present } = await locate(app, source, find);
    return present ? null : para.end;
  } catch (e) {
    if (e instanceof NotAParagraph) return null;
    throw e;
  }
}

/**
 * Give the block a real id, appended to its last line. Only an ANSWER is
 * given one (asks.ts#markAnswered), in a Sitting the plugin keeps; a source is
 * addressed by `addressSource` and never written. `also` is a second change to
 * the note in the same write, so that both are made or neither is.
 */
export async function ensureSourceBlockId(
  app: App,
  source: Source,
  find?: FindAnswer,
  also: (text: string) => string = (text) => text,
): Promise<Ref> {
  const wanted = source.ref.blockId;
  if (wanted && isVirtual(app.metadataCache.getFileCache(source.file), wanted)) return (await addressSource(app, source)).ref;
  const { content, lines, cache, para, present } = await locate(app, source, find);
  const id = present ?? newBlockId(cache);
  // An id already there and nothing to check inside the write: no write at all.
  if (present && !find) return refOf(source.file, id);
  const refuse = () => (find ? new NotAParagraph(NOTE_CHANGED) : changed());
  const last = lines[para.end];
  if (!last?.trim()) throw changed();
  const end = lines.slice(0, para.end + 1).join('\n').length - (last.endsWith('\r') ? 1 : 0);
  const below = lines[para.end + 1];
  const written = await writeNote(app, source.file, (data) => {
    if (!find && data !== content) throw refuse();
    // The owner may be typing on. The id goes to the end of the line as it is by now, if the block still ends there.
    const at = carriedEnd(content, end, data);
    if (at === null) throw refuse();
    if (present) {
      if (!data.slice(0, at).endsWith(`^${id}`)) throw refuse();
      return also(data);
    }
    const next = data.slice(at).split('\n')[1];
    if (next?.trim() && next !== below && !STARTS_A_BLOCK.test(next)) throw refuse();
    return also(`${data.slice(0, at)} ^${id}${data.slice(at)}`);
  });
  if (!written) throw refuse();
  return refOf(source.file, id);
}

const NO_GAP = 'Leave a blank line between the question and your answer, then try again.';
const NO_PLACE_FOR_A_LINK = 'This answer opens with a quote, a table, code or another block that cannot carry the link. Put a line of words first.';
const NO_GAP_BELOW = 'Leave a blank line after the first paragraph of your answer, then try again.';
const UNDERLINED = 'The line of dashes or equals signs turns your words into a heading. Leave a blank line above it, then try again.';

/** Section types where an inline ` ^id` on the last line is valid markdown. */
const ID_INLINE_TYPES = new Set(['paragraph', 'list', 'heading']);

/** The lines one block spans, from the metadata cache. Not paragraphs.ts#Paragraph, which is what the draw offers. */
export interface BlockSpan {
  /** First line of the paragraph (0-based). */
  start: number;
  /** Last line of the paragraph (0-based, inclusive). */
  end: number;
  id?: string;
  type: string;
}

/** The block (section, or list item inside a list) that contains `line`. */
export function blockAt(cache: CachedMetadata | null, line: number): BlockSpan | null {
  const section = cache?.sections?.find(
    (s) => s.position.start.line <= line && line <= s.position.end.line,
  );
  if (!section) return null;
  if (section.type === 'list') {
    const items = (cache?.listItems ?? []).filter(
      (i) => i.position.start.line <= line && line <= i.position.end.line,
    );
    // Innermost item: the one that starts last.
    const item = items.sort((a, b) => b.position.start.line - a.position.start.line)[0];
    if (item) {
      return {
        start: item.position.start.line,
        end: item.position.end.line,
        id: item.id,
        type: 'list',
      };
    }
  }
  return {
    start: section.position.start.line,
    end: section.position.end.line,
    id: section.id,
    type: section.type,
  };
}

/** The cursor is not in something that can carry an inline block id. */
export class NotAParagraph extends Refused {}
