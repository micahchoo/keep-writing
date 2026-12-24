// What a daily note remembers of the threads that left it, so that a
// graduation can be taken back: next week, after a restart, on another
// computer. See CONTEXT.md, "Take back".
//
// It is one property of the daily note, `graduated-asks`, written in the same
// change that takes the words out of the note: the record is there exactly when
// the words are not. It holds what a Piece does not have: the callouts, where
// each stood, the empty lines around the answer, and the properties as they
// were. Never the answers: those are in the Piece, where the owner goes on
// writing them. The links in it are whole values, so Obsidian keeps them right
// when a note is renamed.
//
// Everything here is pure: text in, text out.

import { getFrontMatterInfo } from 'obsidian';
import { ownHeadings, parseAsks } from './asks';
import type { Ask } from './asks';
import { blockOf, rewriteLinks } from './link-text';
import type { LinkAt } from './link-text';
import { ANSWERS } from './links';
import { markdownLines } from './markdown-lines';
import { listOf, readProperties, withProperty } from './properties';
import { formatRef, parseRef } from './refs';

/** The property on a Sitting that names the Pieces its words went to. */
export const GRADUATED = 'graduated';
/** The property on a Sitting that holds the questions those words answered. */
export const RECORD = 'graduated-asks';

/** An id at the end of a line, or alone on it: that is where a table or a quote has one. */
export const ID_AT_END = /(?:^|\s)\^([A-Za-z0-9-]+)\s*$/;

/** A question or a heading of the note, and which of its equals it is, from 0. Null is the start or the end of the note. */
type Mark = [key: string, nth: number] | null;

/** An Ask that left. */
export interface OutAsk {
  /** Its place among all that are out, in the order of the note. */
  n: number;
  /** The callout, every line with its line ending. */
  ask: string;
  /** Its source as a link, unless that is this note: the callout's own would miss a rename. */
  from?: string;
  /** The heading line in the Piece, when it is not the question. */
  heading?: string;
  /** What stood between the callout and the answer, and after the answer, when it is not one empty line. */
  lead?: string;
  tail?: string;
  /** Nothing was written under it. */
  open?: true;
  /** The block ids in the answer. */
  ids?: string[];
  /** A sum of each paragraph of the answer, to say what was written since. It never says that a note is the Piece. */
  sums?: string[];
  /** The same of each heading in the answer of a form that ends no answer: underlined, or set in. */
  heads?: string[];
  /** A quote or a list stood right above the callout, or ended the answer right above the next question. */
  tightAbove?: true;
  tightBelow?: true;
  /** The question or heading before it and the one after it, of those that are in the note. */
  before: Mark;
  after: Mark;
}

/** How links to one id were written: one way, or by note, in order. The full path is not recorded. */
export type Spelled = string | Record<string, string[]>;

export interface OutPiece {
  /** `[[Pieces/The river]]` */
  piece: string;
  title: string;
  /** The entries of `answers` that left with it, as they were in this note. */
  answers: string[];
  spelled?: Record<string, Spelled>;
  asks: OutAsk[];
}

/** A Piece whose words are in this note again, while links to it and the Piece itself are still to do. */
export interface DonePiece extends OutPiece {
  /** A sum of the Piece as it was when its words were copied. */
  read: string;
}

export interface GraduationRecord {
  /** This note as links named it then: a link in a callout still says so after a rename. */
  note: string;
  /** The properties as they would be with every thread back; null when the note had none. */
  was: string | null;
  crlf?: true;
  pieces: OutPiece[];
  /** Taken back, and not finished. Gone again when it is. */
  done?: DonePiece[];
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isMark = (v: unknown): v is Mark => v === null || (Array.isArray(v) && typeof v[0] === 'string' && typeof v[1] === 'number');
const isOptional = (v: unknown): boolean => v === undefined || typeof v === 'string';

function isOutAsk(v: unknown): v is OutAsk {
  return isObject(v) && typeof v['n'] === 'number' && typeof v['ask'] === 'string' && isMark(v['before']) && isMark(v['after'])
    && ['from', 'heading', 'lead', 'tail'].every((k) => isOptional(v[k])) && ['ids', 'sums', 'heads'].every((k) => v[k] === undefined || Array.isArray(v[k]));
}

function isOutPiece(v: unknown): v is OutPiece {
  return isObject(v) && ['piece', 'title'].every((k) => typeof v[k] === 'string')
    && Array.isArray(v['answers']) && Array.isArray(v['asks']) && v['asks'].length > 0 && v['asks'].every(isOutAsk)
    && (v['spelled'] === undefined || isObject(v['spelled']));
}

/** A property as the record, or null when it is not one: a name can be anybody's, and a hand can have changed it. */
export function recordIn(value: unknown): GraduationRecord | null {
  if (!isObject(value) || typeof value['note'] !== 'string' || !Array.isArray(value['pieces'])) return null;
  if (value['was'] !== null && typeof value['was'] !== 'string') return null;
  const { done } = value;
  if (done !== undefined && !(Array.isArray(done) && done.every((d) => isOutPiece(d) && 'read' in d && typeof d.read === 'string'))) return null;
  return value['pieces'].every(isOutPiece) ? value as unknown as GraduationRecord : null;
}

/** The path a `[[link]]` names. */
export const pathIn = (link: string): string => parseRef(link)?.path ?? '';

/** Which Piece of a record this is. By the note alone it is not known: two Pieces can be merged into one. */
export const keyOf = (piece: OutPiece): string => JSON.stringify([piece.piece, likenessOf(piece)]);
/** What a Piece says of itself in every copy of the record, however that names its note. */
export const likenessOf = (piece: OutPiece): string => JSON.stringify([piece.title, piece.asks.map((a) => [a.ask, a.sums])]);

export const idsOf = (piece: Pick<OutPiece, 'asks'>): string[] => piece.asks.flatMap((a) => a.ids ?? []);

export const questionOf = (ask: OutAsk): string => parseAsks(ask.ask)[0]?.question ?? '';
export const headingOf = (ask: OutAsk): string => ask.heading ?? `## ${questionOf(ask)}`;

/** Every id that is out, with the Piece it went to. */
export function movedBy(pieces: OutPiece[]): Map<string, string> {
  return new Map(pieces.flatMap((p) => idsOf(p).map((id): [string, string] => [id, pathIn(p.piece)])));
}

/** A sum of words. Which note a link to a block names is left out: a rename changes that, and nobody wrote it. */
export function sumOf(body: string): string {
  const words = body.replace(/\[\[[^\]|#\n]*(#\^)/g, '[[$1').replace(/\s+/g, ' ').trim();
  let h = 0x811c9dc5;
  for (let i = 0; i < words.length; i++) h = Math.imul(h ^ words.charCodeAt(i), 0x01000193) >>> 0;
  return `${words.length}-${h.toString(36)}`;
}

/** A note as its properties, with both `---` lines, and its body. */
export function partsOf(text: string): { yaml: string; body: string } {
  const at = getFrontMatterInfo(text).contentStart;
  return { yaml: text.slice(0, at), body: text.slice(at) };
}

export const eolOf = (text: string): '\n' | '\r\n' => (/\r?\n/.exec(text)?.[0] === '\r\n' ? '\r\n' : '\n');
export const inEol = (text: string, eol: string): string => text.replace(/\r?\n/g, eol);

/** Whether every line ends the way Windows ends one. */
export const isCrlf = (text: string): boolean => text.includes('\r\n') && !text.replace(/\r\n/g, '').includes('\n');

/** Where line `n` starts, for every line and for the end of the text. */
export function lineStarts(text: string): number[] {
  const at = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) at.push(i + 1);
  return [...at, text.length];
}

/** An Ask's stretch of a text: the callout, what stands before the answer, the answer, what stands after it. */
export function stretchOf(text: string, ask: Ask, starts: number[] = lineStarts(text)): { from: number; to: number; callout: string; lead: string; answer: string; tail: string } {
  const start = (line: number): number => starts[line] ?? text.length;
  const [from, mid, to] = [start(ask.callout.start), start(ask.answer.start), start(ask.answer.end)];
  return { from, to, callout: text.slice(from, mid), ...trimmed(text.slice(mid, to)) };
}

/** Whether the last line is of a block of HTML: that goes on to the next empty line, over a heading too. */
export const endsInHtml = (text: string): boolean => {
  const last = markdownLines(text.trimEnd()).at(-1);
  return last?.verbatim === 'html';
};

/**
 * Whether a callout put right under this text would become a part of what ends
 * there: a quote, a list or HTML. A question with its answer right under it is
 * not one of these, for Obsidian or not: the next question is read as one.
 */
export function takesIn(text: string): boolean {
  const lines = text.split('\n');
  if (lines.pop() !== '') return false;
  const last = lines.slice(lines.findLastIndex((l) => !l.trim() || /^#{1,6}\s/.test(l)) + 1);
  return (last.some((l) => /^\s*(?:>|[-+*]\s|\d+[.)]\s)/.test(l)) || endsInHtml(text)) && !last.some((l) => /^>\s*\[!ask\]/i.test(l));
}

/** Empty lines at each end apart from the words, as threads.ts#threadSections takes them. */
export function trimmed(raw: string): { lead: string; answer: string; tail: string } {
  const lead = /^\s*\n/.exec(raw)?.[0] ?? '';
  const answer = raw.slice(lead.length).trimEnd();
  return { lead, answer, tail: raw.slice(lead.length + answer.length) };
}

// ---------------------------------------------------------------------------
// Where a thread stood

export interface Boundary {
  at: number;
  key: string;
}

/**
 * Where an Ask can stand: before a question, before a heading, or at the end.
 * An answer runs to the next of these, so nothing put in at one can cut an
 * answer in two.
 */
export function boundariesOf(body: string): Boundary[] {
  const starts = lineStarts(body);
  const asks = parseAsks(body).map((a) => ({ at: starts[a.callout.start] ?? 0, key: `> ${a.question}` }));
  const lines = body.split('\n');
  const headings = ownHeadings(body).flatMap((is, i) => (is ? [{ at: starts[i] ?? 0, key: lines[i]?.trim() ?? '' }] : []));
  return [...asks, ...headings].sort((a, b) => a.at - b.at);
}

const markOf = (bounds: Boundary[], i: number): Mark => {
  const bound = bounds[i];
  return bound ? [bound.key, bounds.slice(0, i).filter((b) => b.key === bound.key).length] : null;
};

/** The boundary an Ask stood before, now. `sure` is false when neither of its neighbours is there any more. */
function placeOf(bounds: Boundary[], { before, after }: OutAsk): { i: number; sure: boolean } {
  const all = [...bounds.keys(), bounds.length];
  const keyed = (i: number, mark: Mark): boolean => (bounds[i]?.key ?? null) === (mark?.[0] ?? null);
  const pick = (found: number[], nth: number): number | undefined => found[nth] ?? found.at(-1);
  const both = all.filter((i) => keyed(i, after) && keyed(i - 1, before));
  const right = both.find((i) => markOf(bounds, i)?.[1] === after?.[1] && markOf(bounds, i - 1)?.[1] === before?.[1]) ?? both.at(-1);
  if (right !== undefined) return { i: right, sure: true };
  // What was put in between them since came later, so it stays below.
  const under = before ? pick(all.filter((i) => i > 0 && keyed(i - 1, before)), before[1]) : undefined;
  if (under !== undefined) return { i: under, sure: true };
  const above = after ? pick(all.filter((i) => i < bounds.length && keyed(i, after)), after[1]) : undefined;
  if (above !== undefined) return { i: above, sure: true };
  return before === null ? { i: 0, sure: true } : { i: bounds.length, sure: false };
}

export interface Placed {
  ask: OutAsk;
  /** An offset in the body. */
  at: number;
  sure: boolean;
}

/** Where each Ask that is out would stand in this body, in the order of the note. */
export function placed(body: string, asks: OutAsk[]): Placed[] {
  const bounds = boundariesOf(body);
  return asks
    .map((ask) => {
      const { i, sure } = placeOf(bounds, ask);
      return { ask, at: bounds[i]?.at ?? body.length, sure };
    })
    .sort((a, b) => a.at - b.at || a.ask.n - b.ask.n);
}

/** Write down where they stand in a new body: their order, and their neighbours there. */
export function anchored(body: string, order: { ask: OutAsk; at: number }[]): Map<OutAsk, OutAsk> {
  const bounds = boundariesOf(body);
  return new Map(order.map(({ ask, at }, n) => {
    const next = bounds.findIndex((b) => b.at >= at);
    const i = next < 0 ? bounds.length : next;
    return [ask, { ...ask, n, before: markOf(bounds, i - 1), after: markOf(bounds, i) }];
  }));
}

// ---------------------------------------------------------------------------
// The properties

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
export const sameEntry = (a: unknown, b: unknown): boolean => {
  const [ra, rb] = [parseRef(String(a)), parseRef(String(b))];
  return ra && rb ? formatRef(ra) === formatRef(rb) : a === b;
};

const commentsIn = (yaml: string): string[] =>
  yaml.split('\n').flatMap((line) => /(?:^|\s)#.*$/.exec(line.replace(/"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'/g, '""'))?.[0].trim() ?? []);

/** Whether a comment stands in these properties: somebody's words, that no parser gives back. */
export const hasComment = (yaml: string): boolean => commentsIn(yaml).length > 0;

/** Whether two sets of properties say the same. The order of `answers` is not something anybody says. */
function saySame(a: string, b: string): boolean {
  const said = (yaml: string): unknown[] => {
    const all = readProperties(yaml);
    const answers = [...new Set(listOf(all[ANSWERS]).map((v) => formatRef(parseRef(String(v)) ?? { path: String(v) })))].sort();
    return [Object.entries(all).filter(([k]) => k !== ANSWERS), answers];
  };
  return same(said(a), said(b));
}

/**
 * The properties as they would be with these Pieces back. When nobody has
 * changed them since, that is the text they were, to the byte; Obsidian writes
 * all of them again when a note is renamed, and that is not a change.
 */
export function wholeYaml(yaml: string, record: GraduationRecord | null, answersOf: (piece: OutPiece) => string[], back: (yaml: string) => string): string {
  if (!record) return yaml;
  let text = withProperty(yaml, RECORD, undefined);
  const { [GRADUATED]: graduated } = readProperties(text);
  const named = listOf(graduated).filter((v) => !record.pieces.some((p) => pathIn(p.piece) === pathIn(String(v))));
  if (named.length < listOf(graduated).length) text = withProperty(text, GRADUATED, named.length ? named : undefined);
  text = back(text);
  const answers = listOf(readProperties(text)[ANSWERS]);
  const more = record.pieces.flatMap(answersOf).filter((v, i, all) => !answers.some((a) => sameEntry(a, v)) && all.findIndex((w) => sameEntry(w, v)) === i);
  if (more.length) text = withProperty(text, ANSWERS, [...answers, ...more]);
  const was = record.was ?? '';
  const kept = commentsIn(was);
  if (saySame(was, text) && commentsIn(text).every((c) => kept.includes(c))) return was;
  return text;
}

/** The properties while these Pieces are out: without what they answer, and with their names. */
export function yamlWithout(whole: string, pieces: OutPiece[], out: (yaml: string) => string): string {
  if (pieces.length === 0) return whole;
  let text = out(whole);
  const gone = pieces.flatMap((p) => p.answers.flatMap((v) => [v, out(v)]));
  const answers = listOf(readProperties(text)[ANSWERS]);
  const kept = answers.filter((v) => !gone.some((g) => sameEntry(g, v)));
  if (kept.length < answers.length) text = withProperty(text, ANSWERS, kept.length ? kept : undefined);
  return withProperty(text, GRADUATED, [...listOf(readProperties(text)[GRADUATED]), ...pieces.map((p) => p.piece)]);
}

// ---------------------------------------------------------------------------
// Links

/** Pure: every wikilink to a block that moved, pointed at where it went. Everything but the path stays. */
export function retarget(text: string, namesSitting: (linkPath: string) => boolean, moved: Map<string, string>, rewrite = rewriteLinks): string {
  return rewrite(text, ({ path, sub, markdown }: LinkAt) => {
    const to = /^#\^/.test(sub) ? moved.get(blockOf(sub) ?? '') : undefined;
    return !markdown && path && to && namesSitting(path.trim()) ? { path: to, sub } : null;
  });
}
