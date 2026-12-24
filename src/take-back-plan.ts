// What taking a graduation back makes of the two notes: the daily note with the
// words under their questions again, and what is left of the Piece. Pure: text
// in, text out. take-back.ts finds the notes and writes them.
//
// The daily note says what left it (graduation-record.ts); the words come from
// the Piece as it is now (piece-sections.ts). What the owner wrote on in a
// section goes back with that section. All else, such as an opening, a section
// of their own, a tag or a heading they rewrote, stays in the Piece, and then
// the Piece stays too.

import { parseAsks } from './asks';
import { ID_AT_END, RECORD, anchored, endsInHtml, eolOf, hasComment, headingOf, idsOf, inEol, isCrlf, keyOf, movedBy, partsOf, pathIn, placed, questionOf, recordIn, retarget, sameEntry, sumOf, takesIn, wholeYaml, yamlWithout } from './graduation-record';
import type { GraduationRecord, OutAsk, OutPiece } from './graduation-record';
import { backFrom } from './graduation';
import { blockOf, rewriteBodyLinks, rewriteLinks } from './link-text';
import type { LinkAt, LinkTo } from './link-text';
import { ANSWERS } from './links';
import { buriedIn, headingsIn, holdsIdOf, paragraphsIn, sectionsIn, without } from './piece-sections';
import type { Paragraph, Section } from './piece-sections';
import { RETURN_TO } from './place';
import { listOf, readProperties, withProperty } from './properties';
import { Refused } from './refusal';

export const NOT_WAITING = 'This piece was taken back already, or its daily note was changed on another device. Nothing was changed.';

// ---------------------------------------------------------------------------
// Pure: links to the Piece, named as links to the daily note

/** The blocks that went back, and how links to them are written. */
export interface Homes {
  /** The daily note as a link names it. */
  daily: string;
  /** Ids that stand in the daily note again. Only links to these are changed: any other link can have been meant for something else. */
  went: Set<string>;
  /** Ids that stay in the Piece: links to these are right as they are. */
  stay: Set<string>;
  spelled: NonNullable<OutPiece['spelled']>;
}

/** A heading as a link to it is compared: Obsidian leaves out what a link cannot hold. */
const plainHeading = (text: string): string => text.replace(/[#^|[\]\\:]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();

export interface LinkCount {
  /** Links to the whole Piece, to a heading in it, or to an id that neither goes back nor stays. */
  others: number;
}

/** Pure: for one note, what each of its links to the Piece becomes. A link to a paragraph follows it, written as it was before. */
export function linksBack(homes: Homes, note: string, isPiece: (path: string) => boolean, isDaily: (path: string) => boolean, count: LinkCount = { others: 0 }): (link: LinkAt) => LinkTo | null {
  const nth = new Map<string, number>();
  return ({ path, sub, markdown, code }) => {
    const shown = path.trim();
    const id = blockOf(sub);
    if (!shown || !isPiece(shown)) return null;
    if (id === null || !homes.went.has(id)) {
      if (!code && !(id && homes.stay.has(id))) count.others++;
      return null;
    }
    const spelled = homes.spelled[id];
    const n = nth.get(id) ?? 0;
    nth.set(id, n + 1);
    const was = typeof spelled === 'string' ? spelled : spelled?.[note]?.[n];
    return { path: !markdown && was && isDaily(was.trim()) ? was : homes.daily, sub: `#^${id}` };
  };
}

// ---------------------------------------------------------------------------
// Pure: the Piece without what goes back

export interface Place {
  /** The daily note's path as a link names it. */
  link: string;
  name: string;
  /** The Piece's, the same. */
  piece: string;
  /** The day of a daily note by its name. */
  dayOf: (name: string) => string | null;
  /** Whether a link path written in the daily note, or in the Piece, names one of the two. */
  isPiece: (path: string) => boolean;
  isDaily: (path: string) => boolean;
}

/** Words to show for a stretch of paragraphs: how many, and how they begin. */
export interface Some {
  paragraphs: number;
  words: number;
  begin: string;
}

/** What happened to the Piece since, for the owner to read before anything is changed. */
export interface Since {
  /** Paragraphs in what goes back that did not leave the daily note, or read otherwise now. */
  written: Some | null;
  /** Headings in what goes back that did not leave the daily note. */
  headings: string[];
  /** Paragraphs that left, and paragraphs that go back, when those are fewer. An answer that is gone as a whole is in `unanswered`. */
  fewer: { left: number; back: number } | null;
  /** Questions whose answer is not in the Piece any more. */
  unanswered: string[];
  /** Neither neighbour of the thread is in the daily note any more. */
  atTheEnd: boolean;
  /** What stays in the Piece, in words. Empty: nothing does. */
  stays: string[];
  /** What to call what goes back: by the note, or by the title it left with when that note holds other words too. */
  called: string;
}

const SHOWN = 9;
function someOf(paragraphs: Paragraph[]): Some | null {
  if (paragraphs.length === 0) return null;
  const words = paragraphs.flatMap((p) => p.text.replace(ID_AT_END, '').split(/\s+/).filter(Boolean));
  const begin = words.slice(0, SHOWN).join(' ');
  return { paragraphs: paragraphs.length, words: words.length, begin: words.length > SHOWN ? `${begin}…` : begin };
}

/** “2 paragraphs (13 words)” */
export const howMuch = ({ paragraphs, words }: Some): string => `${paragraphs} ${paragraphs === 1 ? 'paragraph' : 'paragraphs'} (${words} ${words === 1 ? 'word' : 'words'})`;

interface Parted {
  /** For each Ask that left, its section; undefined when the owner took it out. */
  sections: (Section | undefined)[];
  /** What is left in the Piece, before its links are put right; null when nothing is. */
  left: string | null;
  written: Some | null;
  headings: string[];
  fewer: Since['fewer'];
  stays: string[];
  called: string;
  homes: Homes;
  /** The place that was left in the Piece, when it goes along. */
  returnTo: unknown[] | null;
}

const BY_HAND = (daily: string): string => `To take it back all the same, move the words back by hand: their questions are in the property ${RECORD} of ${daily}.`;
const NONE = (name: string, daily: string): string => `“${name}” has none of the block ids (^ and letters at the end of a line) that left ${daily} with the piece, so it is not certain that it is the piece, and nothing was changed. If another note has the name of the piece now, give the piece its name back, then try again. ${BY_HAND(daily)}`;
const NO_IDS = (name: string, daily: string): string => `None of the words that left ${daily} for “${name}” could carry a block id, so it is not certain which they are now, and nothing was changed. ${BY_HAND(daily)}`;
const BURIED = (lines: string[], name: string): string =>
  `In “${name}”, ${lines.map((l) => `“${l}”`).join(' and ')} ${lines.length === 1 ? 'is' : 'are'} read as a part of a code block, a comment, a formula or HTML that begins above ${lines.length === 1 ? 'it' : 'them'}, so nothing was changed. End that block, then try again.`;
const UNSURE = (questions: string[], name: string): string =>
  `It is not certain which words in “${name}” answer ${questions.map((q) => `“${q}”`).join(' and ')}, so nothing was changed. Put the question back as a heading (## and the question) above its words, and nowhere else; or alone if you deleted them. Then try again.`;

const isNothing = (v: unknown): boolean => v === null || v === undefined || v === '' || (Array.isArray(v) && v.every(isNothing));

const idsIn = (text: string): string[] => text.split('\n').flatMap((line) => ID_AT_END.exec(line)?.[1] ?? []);

/** Two entries of `answers` that name one block, however each names its note. */
const sameBlock = (a: unknown, b: unknown): boolean => {
  const [x, y] = [a, b].map((v) => /([^/[|]*)(#\^[A-Za-z0-9-]+)/.exec(String(v)));
  return sameEntry(a, b) || (!!x && !!y && x[1] === y[1] && x[2] === y[2]);
};

/**
 * Whether a note is this Piece: it has an id that left. A name, a title and a
 * heading can all be written again by a person who starts anew: until 2026-12-23
 * such a note went to the trash.
 */
const isPieceOf = (out: OutPiece, text: string): boolean => holdsIdOf(partsOf(text).body, out.asks);

/** Divide a Piece into what goes back and what stays. Refuses when it is not certain which is which. */
function parted(record: GraduationRecord, out: OutPiece, pieceText: string, name: string, place: Place, placeMoves: boolean): Parted {
  const piece = partsOf(pieceText);
  const all = readProperties(piece.yaml);
  if (!isPieceOf(out, pieceText)) throw new Refused((idsOf(out).length ? NONE : NO_IDS)(name, place.name));
  const merged = [...record.pieces, ...(record.done ?? [])].filter((p) => p !== out && place.isPiece(pathIn(p.piece)) && isPieceOf(p, pieceText));
  const { known, unsure } = sectionsIn(piece.body, [out, ...merged].map((p) => p.asks));
  const sections = out.asks.map((ask) => known.get(ask));
  const mine = sections.filter((s) => s !== undefined);
  const others = without(piece.body, [...known.values()]);
  const buried = buriedIn(piece.body, out.asks.filter((_, i) => !sections[i]?.heading || sections[i]?.rewritten).map((ask) => headingOf(ask).trimEnd()));
  if (buried.length) throw new Refused(BURIED(buried, name));
  // An answer that is not found can have been written anew, and then it is among the words that are nobody's.
  const lost = out.asks.filter((ask, i) => unsure.includes(ask) || (!sections[i] && !ask.open && others.trim()));
  if (lost.length) throw new Refused(UNSURE(lost.map(questionOf), name));

  let left = without(piece.body, mine.map((s) => (s.rewritten ? { at: s.from, to: s.to } : s))).replace(/^(?:[ \t]*\r?\n)+/, '');
  if (!left.trim()) left = '';
  const rewritten = mine.filter((s) => s.rewritten).map((s) => s.heading.replace(/^#+\s*/, ''));
  const words = mine.flatMap((s) => paragraphsIn(s.words));
  const unread = out.asks.flatMap((a) => a.sums ?? []);
  const written = words.filter((p) => {
    const i = unread.indexOf(p.sum);
    if (i >= 0) unread.splice(i, 1);
    return i < 0;
  });

  const headings = out.asks.flatMap((ask, i) =>
    headingsIn(sections[i]?.words ?? '').filter((h) => !ask.heads?.includes(h.sum)).map((h) => h.line.replace(/^\s*#+\s*/, '')));

  const kept = out.asks.flatMap((a, i) => (sections[i]?.words ? a.sums ?? [] : [])).length;

  const oldName = record.note.replace(/^.*\//, '');
  const day = place.dayOf(oldName);
  const answers = listOf(all[ANSWERS]).filter((v) => !out.answers.some((a) => sameBlock(a, v)));
  // A place that keep-writing left there: a list. Words under that name are the owner's.
  const hasPlace = Array.isArray(all[RETURN_TO]) && !isNothing(all[RETURN_TO]);
  // What Obsidian's merge brought along with another Piece is not something the owner put here.
  const theirs = answers.filter((v) => merged.some((p) => p.answers.some((a) => sameBlock(a, v))));
  const added = (moves: boolean): string[] => Object.keys(all).filter((key) => {
    const value = all[key];
    if (isNothing(value)) return false;
    if (key === ANSWERS) return answers.length > theirs.length;
    if (key === 'title') return value !== out.title && !merged.some((p) => p.title === value);
    if (key === 'date') return day !== null && String(value) !== day;
    return key !== RETURN_TO || !moves;
  });
  const othersIn = someOf(paragraphsIn(others));
  const mergedIn = merged.filter((p) => p.asks.some((a) => known.has(a)));
  const comment = hasComment(piece.yaml);
  const nothingElse = !left && rewritten.length === 0 && !comment;
  const returnTo = hasPlace && placeMoves && nothingElse && added(true).length === 0 ? listOf(all[RETURN_TO]) : null;
  const properties = added(returnTo !== null);
  const stays = [
    ...(othersIn ? [`${howMuch(othersIn)} that ${othersIn.paragraphs === 1 ? 'is' : 'are'} not under a question of ${place.name} (“${othersIn.begin}”)`] : []),
    ...(mergedIn.length ? [`the words of ${mergedIn.map((p) => `“${p.title}”`).join(', ')} (which left ${place.name} too)`] : []),
    ...(rewritten.length ? [`${rewritten.length === 1 ? 'the heading' : 'the headings'} ${rewritten.map((h) => `“${h}”`).join(', ')}`] : []),
    ...(properties.length ? [`${properties.length === 1 ? 'the property' : 'the properties'} ${properties.join(', ')}`] : []),
    ...(comment ? ['a comment in its properties'] : []),
  ];
  if (left && stays.length === 0) stays.push('its headings');
  return {
    sections,
    left: stays.length ? withProperty(piece.yaml, ANSWERS, answers.length ? answers : undefined) + left : null,
    written: someOf(written),
    headings,
    fewer: words.length < kept ? { left: kept, back: words.length } : null,
    stays,
    called: othersIn || mergedIn.length ? out.title : name,
    homes: { daily: place.link, went: new Set(mine.flatMap((s) => idsIn(s.words))), stay: new Set(stays.length ? idsIn(left) : []), spelled: out.spelled ?? {} },
    returnTo,
  };
}

/** The links between what went and what stays: inside one note, a link to its own paragraph has no path. */
function between(sections: (Section | undefined)[], homes: Homes, place: Place, isDaily: (path: string) => boolean): { went: (link: LinkAt) => LinkTo | null; stayed: (link: LinkAt) => LinkTo | null } {
  const back = linksBack(homes, '', place.isPiece, isDaily);
  const headings = sections.flatMap((s) => (s ? [{ heading: plainHeading(s.heading.replace(/^#+\s*/, '')), id: idsIn(s.words)[0] }] : []));
  const own = (link: LinkAt): boolean => !link.path.trim() && !!link.sub && !link.code;
  /** To a question that is a heading no more: to the first paragraph under it. */
  const toHeading = ({ sub }: LinkAt, path: string): LinkTo | null => {
    const heading = sub.replace(/^#+/, '').trim();
    const id = headings.find((h) => h.heading === plainHeading(heading))?.id;
    return id ? { path, sub: `#^${id}`, alias: heading } : null;
  };
  return {
    went: (link) => {
      if (!own(link)) return back(link);
      const id = blockOf(link.sub);
      if (id) return homes.stay.has(id) ? { path: place.piece, sub: link.sub } : null;
      return toHeading(link, '');
    },
    stayed: (link) => {
      if (!own(link)) return back(link);
      const id = blockOf(link.sub);
      if (id) return homes.went.has(id) ? { path: homes.daily, sub: link.sub } : null;
      return toHeading(link, homes.daily);
    },
  };
}

// ---------------------------------------------------------------------------
// Pure: both notes after it

export interface TakenBack {
  daily: string;
  /** What is left in the Piece; null when nothing is. */
  left: string | null;
  /** The answers as they stand in the daily note now. */
  words: string[];
  homes: Homes;
  since: Since;
  /** Where the first answer is, for the cursor. */
  first: { id: string | null; excerpt: string };
}

const twice = (id: string, name: string, daily: string): string => `A paragraph with the id ^${id} is in “${name}” and in ${daily}, so nothing was changed. If you copied it, delete one of the two and try again.`;

/** The callout as it left, with the links in it that name something by an older name put right. */
function calloutNow(ask: OutAsk, record: GraduationRecord, others: Map<string, string>, place: Place): string {
  let text = ask.ask;
  const was = parseAsks(text)[0]?.sourceRef;
  const now = ask.from?.replace(/^\[\[|(?:\|.*)?\]\]$/g, '');
  if (was && now && was !== now) text = text.replace(`[[${was}`, `[[${now}`);
  const before = record.note.replace(/^.*\//, '');
  return rewriteBodyLinks(text, ({ path, sub }) => {
    const shown = path.trim();
    const here = place.isDaily(shown);
    if (!here && (record.note === place.link || (shown !== record.note && shown !== before))) return null;
    const out = others.get(blockOf(sub) ?? '');
    if (out) return { path: out, sub };
    return here ? null : { path: place.link, sub };
  });
}

/**
 * What stands before an answer and after it: as it was, but for an answer that
 * now begins with a quote, which would be a part of the question, or ends in
 * HTML, which would take in the heading below it.
 */
function edgesOf(ask: OutAsk, answer: string, eol: string): [lead: string, tail: string] {
  const [lead, tail] = [ask.lead ?? eol, ask.tail ?? eol + eol];
  const isSame = paragraphsIn(answer).at(-1)?.sum === ask.sums?.at(-1);
  return [
    lead.includes('\n') || !/^ {0,3}>/.test(answer) ? lead : eol,
    isSame || /\n[^\n]*\n/.test(tail) || !endsInHtml(answer) ? tail : eol + eol,
  ];
}

/** One of the entries of a record. */
const named = <T extends OutPiece>(pieces: T[] | undefined, key: string): T | undefined => pieces?.find((p) => keyOf(p) === key);

/**
 * The daily note with the words of one Piece back in it, and what is left of
 * the Piece. Refuses when the Piece does not hold them, or when a paragraph is
 * in both. Pure, so that it can run inside the change that writes the note.
 */
export function takenBack(dailyText: string, pieceText: string, name: string, key: string, place: Place): TakenBack {
  const record = recordIn(readProperties(dailyText)[RECORD]);
  const out = named(record?.pieces, key);
  if (!record || !out) throw new Refused(NOT_WAITING);
  const others = record.pieces.filter((p) => p !== out);
  const daily = partsOf(dailyText);
  const { sections, left, written, headings, fewer, stays, called, homes, returnTo } = parted(record, out, pieceText, name, place, isNothing(readProperties(daily.yaml)[RETURN_TO]));

  // Obsidian turns Windows line endings into plain ones when a note is typed in, each note for itself.
  const eol = eolOf(dailyText);
  const alike = (text: string): string => (record.crlf && (isCrlf(dailyText) || !dailyText.includes('\r')) ? inEol(text, eol) : text);

  const words = sections.map((s) => s?.words ?? '');
  const already = new Set(idsIn(daily.body));
  const both = words.flatMap(idsIn).find((id) => already.has(id));
  if (both) throw new Refused(twice(both, name, place.name));

  const back = linksBack(homes, '', place.isPiece, place.isDaily);
  const links = between(sections, homes, place, place.isDaily);

  // The properties.
  const fromOthers = backFrom(others, place.link);
  let whole = wholeYaml(daily.yaml, record, (p) => p.answers, (yaml) => fromOthers(rewriteLinks(yaml, back)));
  if (returnTo) whole = withProperty(whole, RETURN_TO, returnTo.map((v) => (typeof v === 'string' ? rewriteBodyLinks(v, back) : v)));

  // The body, with each question where it stood.
  const moved = movedBy(others);
  const mine = new Map(out.asks.map((ask, i) => [ask, i]));
  const spots = placed(daily.body, record.pieces.flatMap((p) => p.asks));
  const order: { ask: OutAsk; at: number }[] = [];
  let body = '';
  let at = 0;
  const put = (text: string): void => {
    if (text && body && !body.endsWith('\n')) body += eol + eol;
    body += text;
  };
  /** Whether a question may stand right under what is there now, as it did before. */
  let mayTouch = true;
  const putDaily = (to: number): void => {
    const text = daily.body.slice(at, to);
    at = to;
    if (!text) return;
    if (text.startsWith('>') && !mayTouch) body += eol;
    put(rewriteBodyLinks(text, back));
    mayTouch = true;
  };
  for (const spot of spots) {
    putDaily(spot.at);
    const i = mine.get(spot.ask);
    if (i === undefined) {
      order.push({ ask: spot.ask, at: body.length });
      continue;
    }
    const { ask } = spot;
    const answer = alike(rewriteBodyLinks(words[i] ?? '', links.went));
    words[i] = answer;
    if (!ask.tightAbove && takesIn(body)) body += eol;
    put(alike(calloutNow(ask, record, moved, place)));
    const [lead, tail] = edgesOf(ask, answer, eol);
    put(alike(lead) + answer + alike(tail));
    mayTouch = !!ask.tightBelow || !takesIn(answer + tail);
  }
  putDaily(daily.body.length);

  // The record says that this one is not finished, until the Piece is gone.
  const marks = anchored(body, order);
  const now: GraduationRecord = {
    ...record,
    note: place.link,
    was: whole || null,
    pieces: others.map((p) => ({ ...p, asks: p.asks.map((a) => marks.get(a) ?? a) })),
    done: [...(record.done ?? []), { ...out, read: sumOf(pieceText) }],
  };
  return {
    daily: withRecord(whole, now, place, eol, alike) + body,
    left: left === null ? null : rewriteLinks(left, links.stayed),
    words: words.filter(Boolean),
    homes,
    since: {
      written,
      headings,
      fewer,
      unanswered: out.asks.filter((a, i) => !words[i] && !a.open).map(questionOf),
      atTheEnd: spots.some((s) => mine.has(s.ask) && !s.sure),
      stays,
      called,
    },
    first: { id: words.flatMap(idsIn)[0] ?? null, excerpt: out.asks[0] ? questionOf(out.asks[0]) : '' },
  };
}

/** The properties of the daily note with this record in them. With no properties of its own to go by, the block is made with its line endings. */
function withRecord(whole: string, now: GraduationRecord, place: Place, eol: string, alike: (text: string) => string): string {
  const moved = movedBy(now.pieces);
  const yaml = withProperty(yamlWithout(whole, now.pieces, (text) => retarget(text, place.isDaily, moved)), RECORD, now);
  return whole ? alike(yaml) : inEol(yaml, eol);
}

/** What is still to do for a Piece whose words are back: its links, and what is left of it. */
export interface Rest {
  left: string | null;
  homes: Homes;
  stays: string[];
  called: string;
}

const SINCE_BACK = (name: string, daily: string): string => `“${name}” was written in since its words went back to ${daily}, so nothing was changed. Compare the two notes and delete “${name}” by hand. Then take it back once more, to finish.`;
const CHANGED_THERE = (name: string, daily: string): string => `The words of “${name}” went back to ${daily}, but do not all stand there as they were, so nothing was changed. Compare the two notes and delete “${name}” by hand. Then take it back once more, to finish.`;

/**
 * Pure: that, or null when the Piece holds none of the words any more: then
 * only the record is left to do. Refuses unless the Piece reads as it did when
 * its words were copied, and each of them stands in the daily note.
 */
export function restOf(dailyText: string, pieceText: string, name: string, key: string, place: Place): Rest | null {
  const daily = partsOf(dailyText);
  const all = readProperties(daily.yaml);
  const record = recordIn(all[RECORD]);
  const piece = named(record?.done, key);
  if (!record || !piece) throw new Refused(NOT_WAITING);
  if (!isPieceOf(piece, pieceText)) return null;
  if (sumOf(pieceText) !== piece.read) throw new Refused(SINCE_BACK(name, place.name));
  const homes = (h: Homes) => linksBack(h, '', place.isPiece, place.isDaily);
  // The place went along only if it is in the daily note now.
  const placeWent = (h: Homes): boolean => JSON.stringify(listOf(readProperties(pieceText)[RETURN_TO]).map((v) => (typeof v === 'string' ? rewriteBodyLinks(v, homes(h)) : v))) === JSON.stringify(listOf(all[RETURN_TO]));
  let part = parted(record, piece, pieceText, name, place, true);
  if (part.returnTo && !placeWent(part.homes)) part = parted(record, piece, pieceText, name, place, false);
  const links = between(part.sections, part.homes, place, place.isDaily);
  const there = new Set(paragraphsIn(daily.body).map((p) => p.sum));
  const words = part.sections.flatMap((s) => paragraphsIn(rewriteBodyLinks(s?.words ?? '', links.went)));
  if (!words.every((p) => there.has(p.sum))) throw new Refused(CHANGED_THERE(name, place.name));
  return { left: part.left === null ? null : rewriteLinks(part.left, links.stayed), homes: part.homes, stays: part.stays, called: part.called };
}

/** Pure: the daily note when all is done for one Piece: the record forgets it, and is gone when it was the last. */
export function finished(dailyText: string, key: string): string {
  const { yaml, body } = partsOf(dailyText);
  const record = recordIn(readProperties(yaml)[RECORD]);
  const piece = named(record?.done, key);
  if (!record || !piece) return dailyText;
  const { done = [], ...rest } = record;
  const more = done.filter((d) => d !== piece);
  if (record.pieces.length === 0 && more.length === 0) return wholeYaml(yaml, record, () => [], (text) => text) + body;
  return withProperty(yaml, RECORD, { ...rest, ...(more.length ? { done: more } : {}) }) + body;
}
