// Which words of a Piece are those that left the daily note. Pure: text in,
// ranges out.
//
// The record names the Piece, but that alone does not say what is in it now.
// Obsidian's own merge puts a Piece at the end of an essay, points the record
// at the essay, and gives the essay the Piece's `title` and `date`. So an
// answer is known by an id that left with it. One that could not carry an id is
// known by the heading that graduation wrote, when that stands there once. Not
// by its words, nor by a title: until 2026-12-23 it was, and each such sign was
// found in a note that was not the Piece.

import { ID_AT_END, headingOf, sumOf, trimmed } from './graduation-record';
import type { OutAsk } from './graduation-record';
import { markdownLines } from './markdown-lines';

export interface Paragraph {
  at: number;
  end: number;
  text: string;
  /** A sum of its words, without the id at its end: a link to a paragraph gives it one, and nobody wrote that. */
  sum: string;
  ids: string[];
}

const ID_ALONE = /^\s*\^([A-Za-z0-9-]+)\s*$/;

/**
 * The paragraphs of a text: what stands between empty lines and headings. A
 * code block is not cut at its empty lines. An id alone, as Obsidian writes it
 * under a table, is the id of what stands above it.
 */
export function paragraphsIn(text: string): Paragraph[] {
  const out: Paragraph[] = [];
  let from: number | null = null;
  let afterHeading = true;
  const close = (end: number): void => {
    if (from === null) return;
    const words = text.slice(from, end).trimEnd();
    const alone = ID_ALONE.exec(words)?.[1];
    const above = out.at(-1);
    if (alone && above && !afterHeading) above.ids.push(alone);
    else out.push({ at: from, end: from + words.length, text: words, sum: sumOf(words.replace(ID_AT_END, '')), ids: words.split('\n').flatMap((l) => ID_AT_END.exec(l)?.[1] ?? []) });
    from = null;
    afterHeading = false;
  };
  for (const { line, at, verbatim, level, under } of markdownLines(text)) {
    if (level || under || (!verbatim && !line.trim())) close(at);
    else from ??= at;
    if (level) afterHeading = true;
  }
  close(text.length);
  return out;
}

export interface Heading {
  at: number;
  /** Where the words under it begin. */
  end: number;
  line: string;
  level: number;
  /** A sum of its words, as a paragraph has one. */
  sum: string;
}

/** The headings of a text as Obsidian has them: of any form, and without the comments in its code. */
export const headingsIn = (text: string): Heading[] => {
  const lines = markdownLines(text);
  return lines.flatMap(({ line, at, end, level }, i) => {
    const under = lines[i + 1]?.under ? lines[i + 1] : undefined;
    return level ? [{ at, end: under?.end ?? end, line: line.trimEnd(), level, sum: sumOf(under ? `${line}\n${under.line}` : line) }] : [];
  });
};

/** Lines that read as headings and are none, because a code block or a comment was opened above them: these in any such block, and each in one that is never closed. */
export const buriedIn = (text: string, headings: string[]): string[] =>
  markdownLines(text).flatMap(({ line, verbatim, open }) => (verbatim && (headings.includes(line.trimEnd()) || (open && /^#{1,6}\s/.test(line))) ? [line.trimEnd()] : []));

export interface Section {
  /** The whole stretch, its heading in it. */
  at: number;
  /** Where the words begin. */
  from: number;
  to: number;
  words: string;
  heading: string;
  /** Whether that line is not the one graduation wrote. */
  rewritten: boolean;
}

export interface PieceSections {
  known: Map<OutAsk, Section>;
  /** Questions whose words cannot be told from others. */
  unsure: OutAsk[];
}

/**
 * Find the section of every Ask. `pieces` are the Asks of each Piece that a
 * record says is in this note, those merged into it too: a heading that two of
 * these have is the heading of neither, unless an id under it says whose it is.
 */
export function sectionsIn(body: string, pieces: OutAsk[][]): PieceSections {
  const asks = pieces.flat();
  const heads = headingsIn(body);
  const paragraphs = paragraphsIn(body);
  const owners = new Map(paragraphs.map((p) => [p, asks.find((a) => a.ids?.some((id) => p.ids.includes(id)))]));

  /**
   * A section runs to the next heading that is not below it. Those of graduation
   * are of level 2, whatever they became. A heading that left with the answer is
   * one of its words, and ends nothing.
   */
  const endOf = (i: number, ask: OutAsk): number => {
    const left = [...ask.heads ?? []];
    return heads.slice(i + 1).find((h) => {
      if (h.level > Math.max(heads[i]?.level ?? 2, 2)) return false;
      const own = left.indexOf(h.sum);
      if (own >= 0) left.splice(own, 1);
      return own < 0;
    })?.at ?? body.length;
  };
  const within = (from: number, to: number): Paragraph[] => paragraphs.filter((p) => p.at >= from && p.at < to);
  const under = (i: number, ask: OutAsk): Paragraph[] => within(heads[i]?.end ?? 0, endOf(i, ask));

  const headFor = new Map<OutAsk, number>();
  const isFree = (i: number): boolean => ![...headFor.values()].includes(i);
  const named = (ask: OutAsk): number[] => [...heads.keys()].filter((i) => isFree(i) && heads[i]?.line === headingOf(ask).trimEnd());
  for (const ask of asks) {
    const i = named(ask).find((n) => under(n, ask).some((p) => owners.get(p) === ask));
    if (i !== undefined) headFor.set(ask, i);
  }
  const unsure = new Set<OutAsk>();
  for (const ask of asks) {
    if (headFor.has(ask)) continue;
    const rivals = asks.filter((a) => !headFor.has(a) && headingOf(a).trimEnd() === headingOf(ask).trimEnd());
    const free = named(ask).filter((i) => !under(i, ask).some((p) => owners.get(p)));
    if (free.length === 0) continue;
    // The same question more than once, and nothing under any of them: which is which moves no words.
    const isEmpty = free.length === rivals.length && pieces.some((all) => rivals.every((a) => all.includes(a))) && free.every((i) => under(i, ask).length === 0);
    if (isEmpty || (rivals.length === 1 && free.length === 1)) rivals.forEach((a, k) => headFor.set(a, free[k] ?? 0));
    else unsure.add(ask);
  }

  // A heading the owner rewrote, over words that begin with ours.
  const rewritten = new Set<OutAsk>();
  for (const ask of asks) {
    if (headFor.has(ask) || unsure.has(ask)) continue;
    const i = [...heads.keys()].find((n) => isFree(n) && under(n, ask).slice(0, 1).some((p) => owners.get(p) === ask));
    if (i === undefined) continue;
    headFor.set(ask, i);
    rewritten.add(ask);
  }
  const known = new Map<OutAsk, Section>();
  for (const [ask, i] of headFor) {
    const at = heads[i]?.at ?? 0;
    const to = Math.min(endOf(i, ask), ...[...headFor.values()].map((n) => heads[n]?.at ?? 0).filter((s) => s > at));
    const from = heads[i]?.end ?? at;
    known.set(ask, { at, from, to, words: trimmed(body.slice(from, to)).answer, heading: heads[i]?.line ?? '', rewritten: rewritten.has(ask) });
  }

  // Under a heading that is not ours, more words than those that left can be anybody's, when the note holds other words too.
  if (rewritten.size > 0 && without(body, [...known.values()]).trim()) {
    for (const ask of rewritten) {
      const section = known.get(ask);
      if (section && within(section.from, section.to).some((p) => owners.get(p) !== ask)) {
        known.delete(ask);
        unsure.add(ask);
      }
    }
  }
  // One paragraph with ids of two answers: they were run together, and nothing says where one ends.
  for (const p of paragraphs) {
    const both = asks.filter((a) => a.ids?.some((id) => p.ids.includes(id)));
    if (both.length > 1) both.forEach((ask) => { known.delete(ask); unsure.add(ask); });
  }
  // Its words are here, and not under a heading that says which they are.
  for (const ask of asks) if (!known.has(ask) && ([...owners.values()].includes(ask) || paragraphs.some((p) => ask.sums?.includes(p.sum)))) unsure.add(ask);
  return { known, unsure: [...unsure] };
}

/** Whether a note has an id that left with these Asks. */
export function holdsIdOf(body: string, asks: OutAsk[]): boolean {
  const ids = new Set(asks.flatMap((a) => a.ids ?? []));
  return paragraphsIn(body).some((p) => p.ids.some((id) => ids.has(id)));
}

/** The body without these sections, byte for byte. */
export function without(body: string, sections: { at: number; to: number }[]): string {
  let left = '';
  let at = 0;
  for (const s of [...sections].sort((a, b) => a.at - b.at)) {
    left += body.slice(at, Math.max(at, s.at));
    at = Math.max(at, s.to);
  }
  return left + body.slice(at);
}
