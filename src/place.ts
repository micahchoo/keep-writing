// A place to return to: where the owner stopped, in their own words or by the
// words they stopped at, and the one thing the next sitting reads to begin
// there. See CONTEXT.md, "Place".
//
// It is kept in the note it points into, as one list property:
//
//   return-to:
//     - "[[Sittings/2026-12-22#^kw-0x3f9a1|The latch was always cold]]"
//     - "2026-12-22T18:40:05+05:30"
//     - "waiting"
//     - "her hands on the latch"
//
// After those four come the owner's own words for earlier places in this note.
// Nothing offers them again, but nobody else wrote them down, so they stay
// where they can be read. The fourth is empty when this place has no words.
//
// In the note itself, and not in `me.md` or today's daily note, because then
// there is nothing to set up, no note is made for it, and it cannot reach
// another device before or after the words it points at. Until 0.10.0 it was
// `next` on `me.md` or on the day's Target; without either it was not written,
// and nobody was told. A `next` is still read (`oldPlace`), never written.
//
// One place waits at a time: the newest, wherever it is. One that was taken or
// dropped stays, marked, because deleting it would put an older one forward.
//
// The paragraph is never written, not even an id. It is found by the id it has,
// or by its words, and never by its line.

import { normalizePath } from 'obsidian';
import type { App, TFile } from 'obsidian';
import { parseAsks, sameAsks, standingAsks } from './asks';
import { answeredInVault } from './links';
import { notSaved, staysWritten, writeNote } from './note-write';
import { fileFacts, paragraphAt, paragraphOf } from './paragraphs';
import type { Paragraph } from './paragraphs';
import { listOf, propertyLines, readProperties, withProperty } from './properties';
import { linksNamed, paragraphTexts, parseRef, refNamed, refOf, resolveRef, stripBlockDecoration, virtualId } from './refs';
import type { Ref } from './refs';
import { Refused } from './refusal';
import { ME_BASENAME, readTarget } from './target';

export const RETURN_TO = 'return-to';
/** What a Bookmark wrote until 0.10.0. */
const NEXT = 'next';
/** On a Sitting, the Pieces its words went to (graduation.ts). */
const GRADUATED = 'graduated';

export type PlaceState = 'waiting' | 'taken' | 'dropped';

/** Where in a note, by what is there. */
export interface Spot {
  /** The id the block has, or its Virtual id; `-2` after that for the second block with the same words. Null for the note itself. */
  id: string | null;
  /** How the block begins. */
  excerpt: string;
}

export interface Place extends Spot {
  /** The note that holds the property. */
  holder: TFile;
  /** The note the link names, which is the holder until words are moved out of it. */
  path: string;
  /** The owner's own words, or null when they pressed once and wrote none. */
  words: string | null;
  /** When it was left, as written. Two notes with the same moment are copies of one place. */
  left: string;
  state: PlaceState;
  /** The owner's own words for the places this note held before. */
  earlier: string[];
  /** Read from a `next`. */
  old?: true;
}

/** A place and what is there now. */
export interface Found {
  place: Place;
  /** What the owner reads: their words, or how the paragraph began. */
  says: string;
  /** The note to open. */
  file: TFile;
  /** False when the paragraph is not in it any more. */
  there: boolean;
  /** The paragraph as a source for a question; null when it is gone or is not one (a question, a quote). */
  paragraph: Paragraph | null;
}

// ---------------------------------------------------------------------------
// Pure: the blocks of a text, and finding one again

interface Block {
  /** Lines, 0-based, both inclusive. */
  start: number;
  end: number;
  text: string;
  id?: string;
  /** The last line that is the block's: the id under a table comes after an empty line. */
  tail: number;
  /** Words typed at its end go on with it. Anything else is closed: they would break it, or be swallowed. */
  open: boolean;
}

const QUOTE = /^\s*>/;
const FENCE = /^\s*(`{3,}|~{3,})/;
/** `$$` and `%%`: to the next of the same, on this line or below. */
const PAIR = /^\s*(\$\$|%%)/;
const HTML = /^ {0,3}(?:<!--|<\/?(?:address|article|aside|audio|blockquote|center|details|div|dl|fieldset|figure|footer|form|h[1-6]|header|hr|iframe|main|nav|ol|p|pre|script|section|style|summary|table|ul|video)\b|(?:<[^>]*>\s*)+$)/i;
const DELIMITER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
/** Right under words it makes them a heading. */
const UNDERLINE = /^ {0,3}(?:=+|-+)\s*$/;
const ITEM = /^\s*(?:[-*+]|\d+[.)])\s/;
const HEADING = /^#{1,6}\s/;
const RULE = /^\s*(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/;
const ID_ALONE = /^\s*\^([A-Za-z0-9-]+)\s*$/;
const ID_AT_END = /\s\^([A-Za-z0-9-]+)\s*$/;

/**
 * Read from the text and not from Obsidian's index: a place is left in the
 * seconds before the note is saved, and found in an editor just opened.
 */
function blocksOf(document: string): Block[] {
  const lines = document.split('\n').map((l) => l.replace(/\r$/, ''));
  const line = (n: number): string => lines[n] ?? '';
  const isTable = (n: number): boolean => line(n).includes('|') && line(n + 1).includes('|') && DELIMITER.test(line(n + 1));
  const starts = (n: number): boolean => [QUOTE, FENCE, PAIR, ITEM, HEADING, RULE, HTML, ID_ALONE].some((r) => r.test(line(n))) || isTable(n);
  /** The line at which something open since line `n` ends, or null when it does not. */
  const until = (n: number, ends: (l: string) => boolean): number | null => {
    const at = lines.findIndex((l, j) => j >= n && ends(l));
    return at < 0 ? null : at;
  };
  const blocks: Block[] = [];
  let i = propertyLines(document);
  const add = (end: number, open: boolean, quoted = false): void => {
    const own = lines.slice(i, end + 1);
    const id = ID_AT_END.exec(own.join('\n'))?.[1];
    const text = quoted ? quotedText(own) : stripBlockDecoration(own.join('\n'));
    if (text) blocks.push({ start: i, end, tail: end, text, open, ...(id ? { id } : {}) });
    i = end + 1;
  };
  while (i < lines.length) {
    const first = line(i);
    const alone = ID_ALONE.exec(first)?.[1];
    const last = blocks[blocks.length - 1];
    if (alone && last && !last.id) { last.id = alone; last.tail = i; }
    if (alone || !first.trim() || RULE.test(first)) { i++; continue; }
    const fence = FENCE.exec(first)?.[1];
    const pair = PAIR.exec(first)?.[1];
    if (fence || pair) {
      const closes = (l: string): boolean => (fence ? l.trim().startsWith(fence) && l.trim().replaceAll(fence.charAt(0), '') === '' : !!pair && l.includes(pair));
      const end = pair && first.split(pair).length > 2 ? i : until(i + 1, closes);
      // Never closed, it runs to the end of the note, and so do words typed there.
      add(end ?? lines.length - 1, end === null);
    } else if (QUOTE.test(first)) {
      let end = i;
      // Words right under a quote are part of it, whether or not they have its mark.
      while (QUOTE.test(line(end + 1)) || (line(end + 1).trim() && !starts(end + 1))) end++;
      add(end, false, true);
    } else if (isTable(i)) {
      let end = i + 1;
      while (line(end + 1).trim() && !starts(end + 1)) end++;
      add(end, false);
    } else if (HTML.test(first)) {
      const end = first.includes('<!--') ? until(i, (l) => l.includes('-->')) : (until(i, (l) => !l.trim()) ?? lines.length) - 1;
      add(end ?? lines.length - 1, end === null);
    } else if (HEADING.test(first)) {
      add(i, false);
    } else {
      let end = i;
      while (line(end + 1).trim() && !starts(end + 1) && !UNDERLINE.test(line(end + 1))) end++;
      const heading = !ITEM.test(first) && UNDERLINE.test(line(end + 1));
      add(heading ? end + 1 : end, !heading);
    }
  }
  return blocks;
}

/** A callout is its title, a quote is its words. */
function quotedText(lines: string[]): string {
  const bare = lines.map((l) => l.replace(/^(?:\s*>)+\s?/, ''));
  const title = /^\[![^\]]*\][+-]?\s*(.*)$/.exec(bare[0] ?? '');
  return (title?.[1] ? title[1] : bare.filter((l) => !/^\[!/.test(l)).join('\n')).replace(ID_AT_END, '').trim();
}

/** Links as they read, and nothing that would end the link the excerpt is kept in. */
const plain = (text: string): string =>
  text.replace(/^#{1,6}\s+/, '').replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/[[\]|]/g, '').replace(/\s+/g, ' ').trim();

const EXCERPT = 160;

/** Pure: how a text begins, on one line, cut between words. */
export function excerptOf(text: string, max: number = EXCERPT): string {
  const all = Array.from(plain(text));
  if (all.length <= max) return all.join('');
  const cut = all.slice(0, max).join('');
  const space = cut.lastIndexOf(' ');
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** Words with their vowel signs, so that Hindi and Malayalam have words too. */
const wordsOf = (text: string): string[] => plain(text).toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

/** Pure: what a line of the editor points at: its block, or the nearest one above, or the first. */
export function spotAt(document: string, line: number): Spot | null {
  const blocks = blocksOf(document);
  const block = blocks.filter((b) => b.start <= line).at(-1) ?? blocks[0];
  if (!block) return null;
  const excerpt = excerptOf(block.text);
  if (block.id) return { id: block.id, excerpt };
  const nth = blocks.filter((b) => b.start <= block.start && b.text === block.text).length;
  return { id: virtualId(block.text) + (nth > 1 ? `-${nth}` : ''), excerpt };
}

function byId(blocks: Block[], id: string | null): Block | null {
  if (!id) return null;
  const real = blocks.find((b) => b.id === id);
  if (real) return real;
  const [, virtual = '', nth = '1'] = /^(kw-[a-z0-9]{7})(?:-(\d+))?$/.exec(id) ?? [];
  const alike = virtual ? blocks.filter((b) => virtualId(b.text) === virtual) : [];
  return alike[Number(nth) - 1] ?? alike.at(-1) ?? null;
}

/** Most of its words must still be there, and well more than in any other block. */
const CLOSE = 0.6;
const AHEAD = 0.2;
/** Fewer words than this are in too many paragraphs to know one by. */
const FEW = 4;

function byWords(blocks: Block[], excerpt: string): Block | null {
  const wanted = wordsOf(excerpt);
  const start = wanted.join(' ');
  if (!start) return null;
  // Written on since: it begins as it did.
  // An excerpt that was cut can end inside a word of a script without spaces.
  const cut = excerpt.endsWith('…') ? excerpt.slice(0, -1) : null;
  const begins = blocks.filter((b) => `${wordsOf(b.text).join(' ')} `.startsWith(`${start} `) || (cut !== null && plain(b.text).startsWith(cut)));
  if (begins.length === 1) return begins[0] ?? null;
  if (begins.length > 1 || wanted.length < FEW) return null;
  const set = new Set(wanted);
  const [best, next] = blocks
    .map((block) => {
      const has = new Set(wordsOf(block.text));
      return { block, share: [...set].filter((w) => has.has(w)).length / set.size };
    })
    .sort((a, b) => b.share - a.share);
  if (!best || best.share < CLOSE || (next && best.share - next.share < AHEAD)) return null;
  return best.block;
}

/** Where to write on. */
export interface Cursor {
  line: number;
  ch: number;
  /** Empty lines to add at the end of a line first; `line` counts them. */
  room?: { line: number; lines: number };
}

/** A paragraph of its own under a line: an empty line above it, and one below when anything follows. */
function roomUnder(lines: string[], above: number): Cursor {
  let empty = 0;
  while (above + empty + 1 < lines.length && !lines[above + empty + 1]?.trim()) empty++;
  const last = above + empty + 1 === lines.length;
  const missing = (last ? 2 : 3) - empty;
  return { line: above + 2, ch: 0, ...(missing > 0 ? { room: { line: above, lines: missing } } : {}) };
}

/**
 * Pure: where to put the cursor so that typing goes on from the place, or null
 * when it is not in this text. At the end of words, that is there. A question,
 * code, a table or a heading is closed, and typing starts a paragraph below it:
 * on a line that is free, or else on one that is made.
 */
export function cursorAt(document: string, spot: Spot): Cursor | null {
  const lines = document.split('\n');
  const blocks = blocksOf(document);
  if (!spot.id && !spot.excerpt) {
    const top = propertyLines(document);
    const last = lines.findLastIndex((l) => l.trim() !== '');
    if (last >= top) return roomUnder(lines, last);
    return { line: top, ch: 0, ...(top === lines.length ? { room: { line: top - 1, lines: 1 } } : {}) };
  }
  let block = byId(blocks, spot.id) ?? byWords(blocks, spot.excerpt);
  if (!block) return null;
  // An answered question: they go on from what they answered.
  const { start } = block;
  const answer = parseAsks(document).find((a) => a.callout.start === start && a.firstParagraph)?.answer;
  if (answer) block = blocks.filter((b) => b.start >= answer.start && b.start < answer.end).at(-1) ?? block;
  return cursorIn(lines, block);
}

const cursorIn = (lines: string[], block: Block): Cursor =>
  block.open ? { line: block.end, ch: (lines[block.end] ?? '').replace(/\r$/, '').replace(/\s+\^[A-Za-z0-9-]+\s*$/, '').length } : roomUnder(lines, block.tail);

/**
 * Pure: where to write the answer to a question, or null when it is not in this text. Of two that are alike it is the
 * open one, or the last. When a word came under it meanwhile, writing goes on behind that.
 */
export function answerCursor(document: string, ask: { question: string; sourceRef: string }): Cursor | null {
  const lines = document.split('\n');
  const same = sameAsks(standingAsks(document), ask);
  const at = same.filter((a) => a.state === 'open').at(-1) ?? same.at(-1);
  if (!at) return null;
  if (at.state === 'open') return roomUnder(lines, at.callout.end);
  const last = blocksOf(document).filter((b) => b.start >= at.answer.start && b.start < at.answer.end).at(-1);
  return last ? cursorIn(lines, last) : roomUnder(lines, at.callout.end);
}

// ---------------------------------------------------------------------------
// Pure: the property

/** This moment with the owner's own clock and its offset, so that two devices agree on the order. */
export function momentOf(date: Date): string {
  const pad = (n: number): string => String(Math.abs(n)).padStart(2, '0');
  const offset = -date.getTimezoneOffset();
  const local = new Date(date.getTime() + offset * 60_000).toISOString().slice(0, 19);
  return `${local}${offset < 0 ? '-' : '+'}${pad(Math.trunc(offset / 60))}:${pad(offset % 60)}`;
}

function valueOf(place: Omit<Place, 'holder'>): string[] {
  const link = `[[${place.path}${place.id ? `#^${place.id}` : ''}${place.excerpt ? `|${place.excerpt}` : ''}]]`;
  const words = place.words === null && place.earlier.length === 0 ? [] : [place.words ?? '', ...place.earlier];
  return [link, place.left, place.state, ...words];
}

function placeIn(holder: TFile, value: unknown): Place | null {
  if (!Array.isArray(value)) return null;
  const [link, left, state, ...own] = value as unknown[];
  if (typeof link !== 'string' || typeof left !== 'string' || Number.isNaN(Date.parse(left))) return null;
  if (state !== 'waiting' && state !== 'taken' && state !== 'dropped') return null;
  const [, target = '', excerpt = ''] = /^\[\[([^|]*?)(?:\|([\s\S]*))?\]\]$/.exec(link) ?? [];
  if (!target) return null;
  const [words = '', ...earlier] = own.map((w) => (typeof w === 'string' ? w : JSON.stringify(w ?? '')));
  const at = target.lastIndexOf('#^');
  return {
    holder, left, state, excerpt,
    path: at < 0 ? target : target.slice(0, at),
    id: at < 0 ? null : target.slice(at + 2),
    words: words || null,
    earlier: earlier.filter(Boolean),
  };
}

// ---------------------------------------------------------------------------
// Leaving

const NOTHING_HERE = 'Nothing is written here yet. Write a line first, or leave the place in your own words.';
const TAKEN_NAME = `This note already has a property named ${RETURN_TO} that is not a place, so nothing was written.`;
/** Also said when a Bookmark's answer is gone the moment after it was kept. */
export const NOT_THERE = 'The note changed at that moment, so the place was not saved. Try again.';

const ATTEMPTS = 4;
const PAUSE_MS = 150;

/**
 * Write into the property and read the note back from disk. An outside write in
 * the same instant can put back an older note and nobody is told, so "left" is
 * said only of what is there. Refuses, with the reason, when it is not.
 */
async function writeAndCheck(app: App, file: TFile, change: (text: string) => string, holds: (properties: Record<string, unknown>) => boolean): Promise<void> {
  try {
    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
      if (attempt > 1) await new Promise((resolve) => { window.setTimeout(resolve, PAUSE_MS); });
      if (await writeNote(app, file, change) && await staysWritten(app, file, (text) => holds(readProperties(text)))) return;
    }
  } catch (e) {
    // Also a note that is gone between the write and the look.
    throw notSaved(file, e);
  }
  throw new Refused(NOT_THERE);
}

/**
 * Leave a place at a line of a note, read with the note's text at the press.
 * Pressed twice at one paragraph, the second press keeps the words of the first.
 * Words for any other place in the note go to `earlier`: they are nowhere else.
 */
export async function leavePlace(app: App, file: TFile, document: string, line: number, words: string | null, now: Date = new Date()): Promise<Place> {
  const spot = spotAt(document, line);
  const own = words?.trim() ? words : null;
  if (!spot && own === null) throw new Refused(NOTHING_HERE);
  // A device whose clock is fast has left a place in the future, and the newest one waits: this one is newer.
  const newer = Math.max(now.getTime(), ...placesOf(app).map((p) => Date.parse(p.left) + 1000).filter((ms) => ms > now.getTime()));
  let place: Place = { holder: file, path: refOf(file).path, id: null, excerpt: '', ...spot, words: own, left: momentOf(new Date(newer)), state: 'waiting', earlier: [] };
  await writeAndCheck(
    app,
    file,
    (text) => {
      const held = readProperties(text)[RETURN_TO];
      const before = placeIn(file, held);
      if (held !== undefined && held !== null && !before) throw new Refused(TAKEN_NAME);
      const words = own ?? (before?.state === 'waiting' && before.id === spot?.id ? before.words : null);
      const passed = before?.words && before.words !== words ? [before.words] : [];
      place = { ...place, words, earlier: [...(before?.earlier ?? []), ...passed] };
      return withProperty(text, RETURN_TO, valueOf(place));
    },
    (properties) => JSON.stringify(properties[RETURN_TO]) === JSON.stringify(valueOf(place)),
  );
  return place;
}

/** Say that a place was taken or dropped. The words stay in the note; it is not offered again. */
export async function closePlace(app: App, place: Place, state: 'taken' | 'dropped'): Promise<void> {
  if (place.old) {
    // One link, or a list of them: whatever else is in it is the owner's.
    const names = (value: unknown): boolean => typeof value === 'string' && parseRef(value)?.blockId === place.id;
    await writeAndCheck(
      app,
      place.holder,
      (text) => {
        const held = listOf(readProperties(text)[NEXT]);
        const others = held.filter((v) => !names(v));
        return others.length === held.length ? text : withProperty(text, NEXT, others.length ? others : undefined);
      },
      (p) => !listOf(p[NEXT]).some(names),
    );
    return;
  }
  const still = (properties: Record<string, unknown>): Place | null => {
    const held = placeIn(place.holder, properties[RETURN_TO]);
    return held?.left === place.left && held.state === 'waiting' ? held : null;
  };
  await writeAndCheck(
    app,
    place.holder,
    (text) => {
      const held = still(readProperties(text));
      return held ? withProperty(text, RETURN_TO, valueOf({ ...held, state })) : text;
    },
    (properties) => still(properties) === null,
  );
}

// ---------------------------------------------------------------------------
// Returning

/** The bookmark an earlier version left: `next`, on the day's Target or on `me`. Its day is the one its link names. */
function oldPlace(app: App, home: TFile | null): Place | null {
  const ref = home && refNamed(app.metadataCache.getFileCache(home), NEXT);
  if (!home || !ref?.blockId) return null;
  const day = /\d{4}-\d{2}-\d{2}/.exec(ref.path)?.[0];
  // Midnight where the owner is: a day read as UTC is the day before, west of it.
  const midnight = new Date(`${day ?? ''}T00:00:00`);
  const left = Number.isNaN(midnight.getTime()) ? '1970-01-01T00:00:00Z' : momentOf(midnight);
  return { holder: home, path: ref.path, id: ref.blockId, excerpt: '', words: null, left, state: 'waiting', earlier: [], old: true };
}

/** Every place in the vault, off Obsidian's index. */
function placesOf(app: App): Place[] {
  return app.vault.getMarkdownFiles().flatMap((file) => placeIn(file, app.metadataCache.getFileCache(file)?.frontmatter?.[RETURN_TO]) ?? []);
}

const newest = (places: Place[]): Place | null => {
  const last = places.reduce<Place | null>((a, b) => (a && Date.parse(a.left) >= Date.parse(b.left) ? a : b), null);
  // A note copied with its properties: closed in one is closed.
  return last && places.some((p) => p.left === last.left && p.state !== 'waiting') ? null : last;
};

/**
 * The place that waits, or null. The newest one there is; on a day spent
 * `about` one note, the newest of that note's own days first. Read off
 * Obsidian's index, so nothing is remembered between two calls.
 */
export async function waitingPlace(app: App, sitting: TFile | null, sittingsFolder: string): Promise<Found | null> {
  const all = placesOf(app);
  const target = sitting && readTarget(app, sitting);
  if (target) {
    const own = all.filter((p) => p.holder.path === target.path || readTarget(app, p.holder)?.path === target.path);
    const old = oldPlace(app, target);
    const found = await findPlace(app, newest(old ? [...own, old] : own), sitting, sittingsFolder);
    if (found) return found;
  }
  const old = oldPlace(app, app.vault.getFileByPath(normalizePath(`${ME_BASENAME}.md`)));
  return findPlace(app, newest(old ? [...all, old] : all), sitting, sittingsFolder);
}

async function findPlace(app: App, place: Place | null, sitting: TFile | null, sittingsFolder: string): Promise<Found | null> {
  if (!place) return null;
  if (place.old) {
    const ref: Ref = { path: place.path, ...(place.id ? { blockId: place.id } : {}) };
    const paragraph = await paragraphAt(app, ref, sittingsFolder);
    // It holds no words of its own: with the paragraph gone, or answered, there is nothing to offer.
    if (!paragraph || paragraph.file.path === sitting?.path || answeredInVault(app).has(paragraph.key)) return null;
    return { place: { ...place, excerpt: excerptOf(paragraph.text) }, says: excerptOf(paragraph.text), file: paragraph.file, there: true, paragraph };
  }
  const says = place.words ?? place.excerpt;
  // The holder first: the link can name another note by now. Then where graduation can have taken the words.
  const named = resolveRef(app, { path: place.path }, place.holder.path)?.file;
  const pieces = linksNamed(app.metadataCache.getFileCache(place.holder), GRADUATED).map((l) => resolveRef(app, { path: parseRef(l.link)?.path ?? '' }, place.holder.path)?.file);
  const files = [...new Set([place.holder, named, ...pieces].filter((f): f is TFile => !!f && f.extension === 'md'))];
  if (!place.id) return { place, says, file: place.holder, there: true, paragraph: null };
  const texts = await Promise.all(files.map(async (file) => ({ file, blocks: blocksOf(await app.vault.cachedRead(file)) })));
  for (const find of [(b: Block[]) => byId(b, place.id), (b: Block[]) => byWords(b, place.excerpt)]) {
    for (const { file, blocks } of texts) {
      const block = find(blocks);
      if (!block) continue;
      const text = block.open ? (await paragraphTexts(app, file)).find((b) => b.line === block.start) : undefined;
      return { place, says, file, there: true, paragraph: text ? paragraphOf(file, fileFacts(app, file, sittingsFolder), text) : null };
    }
  }
  return { place, says, file: place.holder, there: false, paragraph: null };
}

/** After this long, coming back is a new sitting and not a glance at another note. */
const SITTING_GAP_MS = 30 * 60_000;

/** Pure: whether a place was left in an earlier sitting. One left by a device whose clock is far ahead was. */
export function isRested(place: Place, now: Date): boolean {
  return Math.abs(now.getTime() - Date.parse(place.left)) >= SITTING_GAP_MS;
}
