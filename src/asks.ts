// Asks in a Sitting: `> [!ask] question` callouts, their source line, and the
// answer text that follows. The callout is the one thing this plugin parses
// by hand; every regex for it lives here.
//
// This module does not read the Bank, at any remove. What a Bank entry is FOR
// — its Role, and the Closing move that follows from it — is closing.ts's to
// know, and the Interview's to run. `markAnswered` called `runClosing` until
// 2026-09-17, so a callout parser still pulled in the Bank, the Target and the
// paragraph jar; moving the Closing out of this module had only made the
// import one hop longer.
//
// It does not speak to the owner either. `markAnswered` used to show its own
// Notices, so its two callers could see THAT it refused and never why, and a
// callout parser imported `obsidian` at runtime to say three sentences. The
// reason is data now; the Interview's Surface says it.

import type { App, TFile } from 'obsidian';
import { STARTS_A_BLOCK, ensureSourceBlockId, idLineOf } from './blocks';
import type { FindAnswer } from './blocks';
import { answeredKeys, withAnswer } from './links';
import { markdownLines } from './markdown-lines';
import { openView, writeNote } from './note-write';
import { refusalLine } from './refusal';
import { propertyLines } from './properties';
import { formatRef, keyOfRef, parseRef, refOf, stripBlockDecoration } from './refs';
import type { Ref } from './refs';

const ASK_TITLE = /^>\s*\[!ask\][+-]?\s*(.*?)\s*$/i;
// The from-line starts with the word `from`; a pasted or embedded line
// does not, so it is swallowed into the callout without being read as a source.
// Only the link is read: Sittings are append-only, and an old from-line may
// still carry the `about [[...]]` clause of the slotted design.
const FROM_LINE = /^>\s*from\s+\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/i;
/** What we wrote behind the link: nothing, or the clause of the slotted design. Anything else there is a person's. */
const FROM_LINE_WHOLE = /^>\s*from\s+\[\[[^\]]+\]\](?:\s+about\s+\[\[[^\]]*\]\])?\s*$/i;
const DUE_LINE = /^>\s*due:\s*(\d{4}-\d{2}-\d{2})\s*$/i;
/** Written when the owner lets a question go: it stays to be read, and is not open any more. */
const LET_GO_LINE = /^>\s*let go:\s*\d{4}-\d{2}-\d{2}\s*$/i;
/** What else we write in a callout: the pasted source, and the embed that stood there until 2026-09-29. */
const PASTED_LINE = /^>\s*(?:>.*|!\[\[[^\]]*\]\]\s*)?$/;
const HEADING = /^#{1,6}\s/;
/** The first line of an answer from before, folded in the question that is asked again. Its words are no source of the question. */
const FOLD_LINE = /^>\s*>\s*\[!quote\]-\s+What you wrote in \[\[/;

/** Pure: that line without its marks. A callout of Obsidian's own, so it folds without this plugin too. */
export const foldTitle = (answers: { ref: Ref; name: string }[]): string =>
  `[!quote]- What you wrote in ${answers.map((a) => `[[${formatRef(a.ref)}|${a.name}]]`).join(', ')}`;
const ASKED_HEADING = /^#{1,6}\s+Asked\s*$/;

/**
 * Which lines are headings, so that they end an answer or a section. A line of
 * a code block is none. Every Ask is read by itself, and a block that is not
 * closed before the next one does not count: it is one that is being typed, and
 * the Asks below it are still Asks.
 */
export function headingLines(lines: string[]): boolean[] {
  const is = lines.map((l) => HEADING.test(l));
  let from = 0;
  for (let to = 1; to <= lines.length; to++) {
    if (to < lines.length && !ASK_TITLE.test(lines[to] ?? '')) continue;
    if (is.slice(from, to).includes(true)) {
      const read = markdownLines(lines.slice(from, to).join('\n'));
      read.forEach(({ verbatim, open }, i) => { if (verbatim && !open) is[from + i] = false; });
    }
    from = to;
  }
  return is;
}

export interface LineRange {
  /** First line, 0-based. */
  start: number;
  /** Last line, 0-based, inclusive. */
  end: number;
}

export interface Ask {
  question: string;
  /** Source ref as written inside the brackets, e.g. `Bank/craft#^b1`. Empty if malformed. */
  sourceRef: string;
  due?: string;
  callout: LineRange;
  /** Answer lines: from the callout's end to the next Ask, heading or EOF. `end` is exclusive. */
  answer: { start: number; end: number };
  /** First non-blank run of lines in the answer, or null if the answer is empty. */
  firstParagraph: LineRange | null;
  /** Original answer text, captured with its range before any asynchronous mutation. */
  firstParagraphText?: string;
  answered: boolean;
  /** It was asked again: answers from before are folded in it. */
  again?: true;
}

/**
 * Parse a Sitting's markdown into Asks. `isAnswered` says whether a source
 * ref already has an `answers` link from this note (the caller reads the
 * note's frontmatter; this function reads only the body).
 */
export function parseAsks(
  markdown: string,
  isAnswered: (sourceRef: string) => boolean = () => false,
): Ask[] {
  const lines = markdown.split('\n');
  const isHeading = headingLines(lines);
  const asks: Ask[] = [];
  let i = 0;
  while (i < lines.length) {
    const title = ASK_TITLE.exec(lines[i] ?? '');
    if (!title) {
      i++;
      continue;
    }
    const start = i;
    let end = i;
    while (end + 1 < lines.length && (lines[end + 1] ?? '').startsWith('>')) end++;

    let sourceRef = '';
    let due: string | undefined;
    for (let j = start + 1; j <= end; j++) {
      const line = lines[j] ?? '';
      const from = FROM_LINE.exec(line);
      if (from && !sourceRef) sourceRef = (from[1] ?? '').trim();
      const d = DUE_LINE.exec(line);
      if (d) due = d[1];
    }

    let answerEnd = end + 1;
    while (answerEnd < lines.length) {
      if (ASK_TITLE.test(lines[answerEnd] ?? '') || isHeading[answerEnd]) break;
      answerEnd++;
    }

    const ask: Ask = {
      question: title[1] ?? '',
      sourceRef,
      callout: { start, end },
      answer: { start: end + 1, end: answerEnd },
      firstParagraph: firstParagraph(lines, end + 1, answerEnd),
      answered: sourceRef ? isAnswered(sourceRef) : false,
    };
    if (ask.firstParagraph) ask.firstParagraphText = lines.slice(ask.firstParagraph.start, ask.firstParagraph.end + 1).join('\n');
    if (due) ask.due = due;
    if (lines.slice(start + 1, end + 1).some((l) => FOLD_LINE.test(l))) ask.again = true;
    asks.push(ask);
    i = answerEnd;
  }
  return asks;
}

/** An Ask as it stands in its note: nobody has written under it, somebody has, or it was let go. */
export type AskState = 'open' | 'written' | 'let go';

export interface StandingAsk extends Ask {
  state: AskState;
  /** The words of the owner's that it asks about, as they are pasted in it. */
  pasted: string;
  /** Lines that a person typed in the callout itself. */
  typed: string;
}

/** What is left of a line when the signs of Markdown are taken off it: a bullet or a box alone is no word yet. */
const wordsIn = (line: string): string =>
  line.replace(/%%.*?%%|<!--.*?-->/g, '').replace(/(?:^|\s)\^[A-Za-z0-9-]+\s*$/, '').replace(/^[\s>]*(?:(?:[-*+]|\d+[.)])(?:\s+\[.?\])?(?=\s|$)|#{1,6}(?=\s|$))?/, '').replace(/^\s*[-*_=\s]+$/, '').trim();

/** `1.` by itself: an item that waits for its words. */
const EMPTY_NUMBER = /^\s*(\d+)[.)]\s*$/;

/**
 * Whether there are words in these lines. A template numbers its empty items from 1 on. Any other number that stands alone
 * is what a person wrote: `1987.` answers "When were you born?".
 */
function hasWords(lines: string[]): boolean {
  let item = 0;
  return lines.some((l) => {
    const n = EMPTY_NUMBER.exec(l)?.[1];
    if (n === undefined) return !!wordsIn(l);
    if (Number(n) !== 1 && Number(n) !== item + 1) return true;
    item = Number(n);
    return false;
  });
}

/**
 * Pure: the questions this plugin put in a note, and how each stands. One that Obsidian does not show as a question is
 * none: in a block of code, in a comment, or further down in a quote. So is one without a source, which a person typed.
 *
 * "Open" is what Finish calls open: nothing is written under it. Words that were never finished are words. A picture is
 * an answer; a heading, a bullet or a comment by itself is not, because a template puts those there. Words under any smaller
 * heading that follows are an answer too, also when the question stands under one of the same size: whoever wrote there has
 * seen the question. Only the state reads so far; what moves with an answer is `wholeAsks`'s to say.
 */
export function standingAsks(markdown: string): StandingAsk[] {
  const lines = markdown.replace(/\r/g, '').split('\n');
  const top = propertyLines(markdown);
  const read = markdownLines(lines.slice(top).join('\n'));
  const hidden = (n: number): boolean => n < top || !!read[n - top]?.verbatim;
  const isHeading = headingLines(lines);
  return wholeAsks(lines.join('\n')).flatMap((ask) => {
    const { start, end } = ask.callout;
    if (!ask.sourceRef || hidden(start) || (start > top && lines[start - 1]?.startsWith('>'))) return [];
    const inside = lines.slice(start + 1, end + 1);
    const typed = inside.filter((l) => ![FROM_LINE_WHOLE, DUE_LINE, LET_GO_LINE, PASTED_LINE].some((r) => r.test(l)));
    let to = ask.answer.end;
    while (to < lines.length && !ASK_TITLE.test(lines[to] ?? '') && !(isHeading[to] && levelOf(lines[to] ?? '') <= 2)) to++;
    const under = hasWords(lines.slice(ask.answer.start, to).filter((l, i) => {
      const at = read[ask.answer.start + i - top];
      // A line with dashes right below it is a heading to Obsidian, and words to the one who wrote it.
      return !(at?.verbatim === 'comment' || (at?.verbatim === 'html' && /^\s*<!--/.test(l)) || (at?.level && HEADING.test(l.trimStart())));
    }));
    const state: AskState = inside.some((l) => LET_GO_LINE.test(l)) ? 'let go' : typed.length || under ? 'written' : 'open';
    const fold = inside.findIndex((l) => FOLD_LINE.test(l));
    return [{ ...ask, state, typed: typed.map((l) => l.replace(/^>\s?/, '')).join('\n'), pasted: inside.slice(0, fold < 0 ? undefined : fold).filter((l) => /^>\s*>/.test(l)).map((l) => l.replace(/^>\s*>\s?/, '')).join('\n') }];
  });
}

/** Pure: the Asks of a note that are this very question: its words and its source. */
export const sameAsks = <T extends Pick<Ask, 'question' | 'sourceRef'>>(asks: T[], a: Pick<Ask, 'question' | 'sourceRef'>): T[] =>
  asks.filter((b) => b.question === a.question && b.sourceRef === a.sourceRef);

/** Pure: the note with an Ask let go: one line in its callout, under the source. Under pasted words it would run on in them. */
export const withLetGo = (markdown: string, ask: Ask, day: string): string => underSource(markdown, ask, `> let go: ${day}`);

function underSource(markdown: string, ask: Ask, written: string): string {
  const lines = markdown.split('\n');
  const from = lines.findIndex((l, i) => i > ask.callout.start && i <= ask.callout.end && FROM_LINE.test(l));
  if (from < 0) return markdown;
  const line = lines[from] ?? '';
  // The last line of a note has no line ending: the one it gets is that of the line above.
  const eol = line.endsWith('\r') || (from === lines.length - 1 && lines[from - 1]?.endsWith('\r')) ? '\r' : '';
  lines.splice(from, 1, line.replace(/\r?$/, eol), `${written}${line.endsWith('\r') ? '\r' : ''}`);
  return lines.join('\n');
}

/** Pure: the note with an Ask to be asked again on a day: `> due: 2027-03-12` under its source. Null takes the day away. */
export function withDue(markdown: string, ask: Ask, day: string | null): string {
  let text = markdown;
  for (let next = without(text, ask, DUE_LINE); next !== text; next = without(text, ask, DUE_LINE)) text = next;
  return day === null ? text : underSource(text, ask, `> due: ${day}`);
}

/** Pure: that line taken out again. */
export const withoutLetGo = (markdown: string, ask: Ask): string => without(markdown, ask, LET_GO_LINE);

/** Pure: the first line of this kind in the callout taken out. The callout can have become shorter by a line that is out already. */
function without(markdown: string, ask: Ask, kind: RegExp): string {
  const lines = markdown.split('\n');
  const at = lines.findIndex((l, i) => i > ask.callout.start && i <= ask.callout.end && kind.test(l));
  if (at < 0) return markdown;
  const [gone = ''] = lines.splice(at, 1);
  if (at === lines.length && !gone.endsWith('\r')) lines[at - 1] = (lines[at - 1] ?? '').replace(/\r$/, '');
  return lines.join('\n');
}

const levelOf = (heading: string): number => heading.search(/\s/);

/**
 * Pure: the Asks, each with what stands under smaller headings in its answer. An answer ends at any heading for one who
 * writes in it; when it leaves the note, or something is put in after it, `### On the bank` and the words below are a part
 * of it: they stayed behind until 2026-12-23. A heading of the section's own level, or right above the next Ask, is not.
 */
export function wholeAsks(markdown: string): Ask[] {
  const lines = markdown.split('\n');
  const isHeading = headingLines(lines);
  let seen = 0;
  let section = 2;
  return parseAsks(markdown).map((ask) => {
    for (; seen < ask.callout.start; seen++) if (isHeading[seen]) section = Math.max(levelOf(lines[seen] ?? ''), 2);
    const { start } = ask.answer;
    let { end } = ask.answer;
    while (end < lines.length && !ASK_TITLE.test(lines[end] ?? '') && !(isHeading[end] && levelOf(lines[end] ?? '') <= section)) end++;
    if (ASK_TITLE.test(lines[end] ?? '')) {
      for (let last = end; last > ask.answer.end && (isHeading[last - 1] || !lines[last - 1]?.trim());) if (isHeading[--last]) end = last;
    }
    seen = end;
    return end === ask.answer.end ? ask : { ...ask, answer: { start, end }, firstParagraph: firstParagraph(lines, start, end) };
  });
}

/** Pure: which lines are headings of the note, and not a part of an answer. */
export function ownHeadings(markdown: string): boolean[] {
  const is = headingLines(markdown.split('\n'));
  for (const { answer } of wholeAsks(markdown)) is.fill(false, answer.start, answer.end);
  return is;
}

function firstParagraph(lines: string[], from: number, to: number): LineRange | null {
  let s = from;
  while (s < to && (lines[s] ?? '').trim() === '') s++;
  if (s >= to) return null;
  let e = s;
  while (e + 1 < to && (lines[e + 1] ?? '').trim() !== '') e++;
  return { start: s, end: e };
}

/**
 * Pure: the whole answer under an Ask, as the person wrote it, with block ids
 * stripped. This is what the model reads; the block id marks only the first
 * paragraph, as the link anchor.
 */
export function answerText(markdown: string, ask: Ask): string {
  return markdown
    .split('\n')
    .slice(ask.answer.start, ask.answer.end)
    .map((l) => l.replace(/\s+\^[A-Za-z0-9-]+\s*$/, ''))
    .join('\n')
    .trim();
}

/**
 * Pure: every question already put to the owner about one block of a Sitting.
 * Two ways an Ask is about a block: the block sits in its answer, or the Ask
 * was composed from the block and cites it as its source. `isSource` tells
 * the second apart, because comparing refs needs the vault to resolve them.
 *
 * This is the `asked` set a Revisit is measured against. A Sitting block is
 * almost always the first paragraph of an answer, so it always has at least
 * one question hanging on it, and without this the draw could hand that
 * question straight back days later.
 */
export function questionsAbout(
  asks: Ask[],
  line: number,
  isSource: (sourceRef: string) => boolean,
): string[] {
  return asks
    .filter((a) => (line >= a.answer.start && line < a.answer.end) || (!!a.sourceRef && isSource(a.sourceRef)))
    .map((a) => a.question);
}

/**
 * Asks of a Sitting, with answered-ness read from THIS note's own `answers`
 * property.
 *
 * That is narrower than the canon — "a source is answered when any block
 * carries an `answers` link to it", which is what `links.ts#answeredInVault`
 * reads — and it is deliberate. An answer to an Ask lands in the Sitting that
 * holds the Ask, so the two readings agree; widening this one would mean a
 * vault scan on every keystroke in a Sitting, for a case that cannot arise.
 * Do not "fix" it into the vault-wide reading.
 */
export async function asksOf(app: App, file: TFile): Promise<Ask[]> {
  return asksIn(app, file, await app.vault.cachedRead(file));
}

/** `asksOf` for text already in hand: a menu opens before a read could finish. */
export function asksIn(app: App, file: TFile, content: string): Ask[] {
  const answered = new Set(answeredKeys(app, file));
  return parseAsks(content, (src) => {
    const ref = parseRef(src);
    const key = ref && keyOfRef(app, ref, file.path);
    return !!key && answered.has(key);
  });
}

/** Pure: the Ask a line belongs to, its question or its answer. */
export function askAt(asks: Ask[], line: number): Ask | null {
  return asks.find((a) => a.callout.start <= line && line < a.answer.end) ?? null;
}

/**
 * An answer as the owner pointed at it: which Ask, and what it said. Never a
 * line. A sync or another device can write the note between the press and the
 * mark, and a line number then names someone else's answer: 3 of 24 marks went
 * to the answer above when that was tried (2026-12-22).
 */
export interface PickedAnswer {
  path: string;
  question: string;
  sourceRef: string;
  /** The first paragraph, without block ids. */
  text: string;
  /** Asks in the note with this question and source; and of those, the ones with this text. */
  twins: number;
  alike: number;
  /** Which of the `alike` this is, from 0. */
  nth: number;
}

/**
 * Pure: the Ask whose answer carries a block id, or null. Of two that do, as a copy makes them, the one with the
 * question it had. The id may stand anywhere in the answer: words can be put above the paragraph that got it.
 *
 * Until 0.12.0 the End key put the cursor behind the id, and what was typed there made it plain text: `river. ^k1 and more`.
 * That answer is still known, by its question and the id in its words, when only one answer has both.
 */
export function askWithId(markdown: string, id: string, was: Pick<Ask, 'question' | 'sourceRef'>): Ask | null {
  const lines = markdown.split('\n');
  const carries = new RegExp(`(?:^|\\s)\\^${id}\\s*$`);
  const asks = parseAsks(markdown).filter((a) => lines.slice(a.answer.start, a.answer.end).some((l) => carries.test(l)));
  const whole = twinsOf(asks, was)[0] ?? asks[0];
  if (whole) return whole;
  // `^k1x` at the end of a line is an id of another name; `^k1x and more` is one that was typed on.
  const broken = new RegExp(`(?:^|\\s)\\^${id}(?![A-Za-z0-9-]*\\s*$)`);
  const known = twinsOf(parseAsks(markdown), was).filter((a) => lines.slice(a.answer.start, a.answer.end).some((l) => broken.test(l)));
  return known.length === 1 ? known[0] ?? null : null;
}

/** Pure: whether Obsidian takes it for an id: it stands at the end of a paragraph, and not only at the end of a line. */
export function idStands(markdown: string, ask: Ask, id: string): boolean {
  const lines = markdown.split('\n').slice(ask.answer.start, ask.answer.end);
  const carries = new RegExp(`(?:^|\\s)\\^${id}\\s*$`);
  return lines.some((l, i) => carries.test(l) && (!lines[i + 1]?.trim() || STARTS_A_BLOCK.test(lines[i + 1] ?? '')));
}

const plainText = (ask: Ask): string =>
  (ask.firstParagraphText ?? '').split('\n').map((l) => l.replace(/\s+\^[A-Za-z0-9-]+\s*$/, '').trimEnd()).join('\n');

const twinsOf = sameAsks<Ask>;

/** Pure: the answer at a line of the text in the editor, or null when the line is under no Ask. */
export function pickAnswer(path: string, document: string, line: number): PickedAnswer | null {
  const asks = parseAsks(document);
  const ask = askAt(asks, line);
  if (!ask) return null;
  const text = plainText(ask);
  const twins = twinsOf(asks, ask);
  const alike = twins.filter((b) => plainText(b) === text);
  return { path, question: ask.question, sourceRef: ask.sourceRef, text, twins: twins.length, alike: alike.length, nth: alike.indexOf(ask) };
}

/**
 * Pure: that answer in the note as it is now, or null when there is any doubt.
 * An Ask that is the only one of its kind is that Ask, whatever was typed in
 * it since. One question asked twice is told apart by the answer's words, and
 * the same words twice by their order.
 */
export function findAnswer(asks: Ask[], picked: PickedAnswer): Ask | null {
  const twins = twinsOf(asks, picked);
  if (picked.twins === 1 && twins.length === 1) return twins[0] ?? null;
  const alike = twins.filter((b) => plainText(b) === picked.text);
  return alike.length === picked.alike ? alike[picked.nth] ?? null : null;
}

/** Pure: whether two presses were on one answer. */
export function sameAnswer(a: PickedAnswer, b: PickedAnswer): boolean {
  if (a.path !== b.path || a.question !== b.question || a.sourceRef !== b.sourceRef) return false;
  return (a.twins === 1 && b.twins === 1) || (a.text === b.text && a.nth === b.nth);
}

/**
 * Pure: what to tell the owner when a heading is why no answer is at this line,
 * or null when it is not. A heading ends an answer, so words under one are in
 * no answer though they look as if they were. Only a heading deeper than the
 * section's own is taken for part of an answer.
 */
export function headingReason(document: string, line: number): string | null {
  const lines = document.split('\n');
  const isHeading = headingLines(lines);
  const levels = lines.map((l, i) => (isHeading[i] ? l.search(/\s/) : 0));
  const above = parseAsks(document).filter((a) => a.callout.start <= line).at(-1);
  if (!above) return null;
  const section = levels.slice(0, above.callout.start).filter(Boolean).at(-1) ?? 2;
  const between = levels.slice(above.answer.end, Math.max(line, above.answer.end) + 1).filter(Boolean);
  if (between.length === 0 || between.some((l) => l <= section)) return null;
  if (!above.firstParagraph) return 'This answer starts with a heading, and a heading ends an answer. Put a line of words above it, then try again.';
  return line < above.answer.end ? null : 'A heading ends the answer, and the cursor is below one. Put the cursor above the heading, then try again.';
}

/**
 * Pure: the block id of an answer that is kept already, or null. `answered`
 * alone is not enough: it is read by source, and one question can be asked
 * twice in a note, so the answer must carry an id too, and carry it where
 * marking puts one: at the end of its first block. An id further down, on the
 * second item of a list, is the owner's own.
 */
export function keptId(ask: Ask): string | null {
  if (!ask.answered || !ask.firstParagraphText) return null;
  const [first = '', ...rest] = ask.firstParagraphText.split('\n');
  const idBefore = (ends: (line: string) => boolean): string | null => {
    const next = rest.findIndex(ends);
    const block = [first, ...(next < 0 ? rest : rest.slice(0, next))].join('\n');
    return /\s\^([A-Za-z0-9-]+)\s*$/.exec(block)?.[1] ?? null;
  };
  // Obsidian reads a table right under a line as one block with it, and the id goes after its last row.
  return idBefore((l) => STARTS_A_BLOCK.test(l)) ?? idBefore((l) => STARTS_A_BLOCK.test(l) && !/^\s*\|/.test(l));
}

/**
 * Whether the id that ends this line is the one of a kept answer, by the text in the editor. A property that was written a
 * moment ago may not be in Obsidian's index yet, so the text counts too.
 */
export function endsKeptAnswer(app: App, file: TFile, document: string, line: number, id: string): boolean {
  const ask = askAt(asksIn(app, file, document), line);
  if (!ask?.firstParagraph || !ask.sourceRef) return false;
  const properties = /^---\n[\s\S]*?\n---(?:\n|$)/.exec(document)?.[0] ?? '';
  const answered = ask.answered || properties.includes(`[[${ask.sourceRef}]]`);
  if (!answered) return false;
  // One that we make, wherever it stands: words put above a kept paragraph get an id of their own at the next press, and
  // questions and links can still name the first. Obsidian makes the same form, and there it does no harm either.
  if (MADE.test(id)) return true;
  // A name that its owner gave is kept as keptId says, at the end of the first block; but one may be typing below it now.
  const { start, end } = ask.firstParagraph;
  const lines = document.split('\n');
  return line <= end && !lines.slice(start, line).some((l) => /\s\^[A-Za-z0-9-]+\s*$/.test(l)) && !lines.slice(start + 1, line + 1).some((l) => STARTS_A_BLOCK.test(l) && !/^\s*\|/.test(l));
}

/** An id as `newBlockId` makes it. */
const MADE = /^[a-z0-9]{6}$/;

export interface AskOptions {
  /** Absolute due date, written as a `due:` line. */
  due?: string;
  /**
   * Paste the source's words under the from-line, one `> > ` line each, so the
   * Ask reads in place. Not an embed: a virtual id cannot be transcluded, since
   * the note does not carry it. Quoted a level deeper so no pasted line reads
   * as `from` or `due`. Embeds were written until 2026-09-29.
   */
  paste?: string;
  /** Lines of the callout with the answers from before (answers-before.ts#foldsOf). */
  folds?: string[];
  /** The line that somebody's cursor is on. When it is an empty one at the end, it stays an empty one of theirs, above the Ask. */
  cursor?: number;
}

/**
 * Pure: the `## Asked` section's bounds. `heading` is its line, -1 when the
 * note has no such heading; `end` is the next heading that is not in an answer, or the end of the note.
 *
 * The section matters because a Sitting holds Asks OUTSIDE it: the template
 * carries the Closing move under a later heading, so every Sitting is born
 * holding one. Whoever asks "is this note untouched?" must ask it of the
 * section, not of the note.
 */
function askedSection(lines: string[]): { heading: number; end: number } {
  const isHeading = ownHeadings(lines.join('\n'));
  const heading = lines.findIndex((l, i) => isHeading[i] && ASKED_HEADING.test(l));
  if (heading < 0) return { heading: -1, end: lines.length };
  let end = heading + 1;
  while (end < lines.length && !isHeading[end]) end++;
  return { heading, end };
}

/**
 * Pure: the Asks inside the `## Asked` section — the ones a draw put there.
 * An Ask the template carried in under a later heading is not one of them.
 */
export function asksInSection(markdown: string): Ask[] {
  const { heading, end } = askedSection(markdown.split('\n'));
  if (heading < 0) return [];
  return parseAsks(markdown).filter((a) => a.callout.start > heading && a.callout.start < end);
}

/**
 * Pure: append an Ask callout at the end of the `## Asked` section (creating
 * the heading if missing) followed by one blank line and an empty line for
 * the cursor. Returns the new text and the cursor line.
 */
export function appendAsk(
  markdown: string,
  question: string,
  sourceRef: string,
  opts: AskOptions = {},
): { text: string; cursorLine: number } {
  const { due, paste, folds = [], cursor = -1 } = opts;
  const lines = markdown.split('\n');
  let { heading, end: sectionEnd } = askedSection(lines);
  if (heading < 0) {
    while (lines.length > cursor + 1 && (lines[lines.length - 1] ?? '').trim() === '') lines.pop();
    if (lines.length) lines.push('');
    lines.push('## Asked');
    heading = lines.length - 1;
    sectionEnd = lines.length;
  }
  let insertAt = sectionEnd;
  const last = Math.max(heading, cursor < sectionEnd ? cursor : -1);
  while (insertAt > last + 1 && (lines[insertAt - 1] ?? '').trim() === '') insertAt--;

  const block = ['', `> [!ask] ${question.trim()}`, `> from [[${sourceRef}]]`];
  // Under pasted words it would run on in them.
  if (due) block.push(`> due: ${due}`);
  if (paste !== undefined) block.push(...paste.split('\n').map((l) => `> > ${l}`.trimEnd()));
  if (folds.length) block.push('>', ...folds);
  block.push('', '');
  lines.splice(insertAt, sectionEnd - insertAt, ...block);
  return { text: lines.join('\n'), cursorLine: insertAt + block.length - 1 };
}

/** Finds the line where an answer starts, in whatever text the editor holds; null while the Ask is not in it. */
export type FindLine = (text: string) => number | null;

/**
 * Pure: where to write the answer to an Ask just added. The editor shows the
 * note as it was for a moment after a write, and a line number from the new
 * text then names the question itself. So the Ask is looked for: the last of
 * its kind in its section, once there are as many as were written.
 */
function answerLine(question: string, sourceRef: string, count: number): FindLine {
  return (text) => {
    const twins = twinsOf(asksInSection(text), { question, sourceRef });
    const ask = twins.at(-1);
    return ask && twins.length >= count ? ask.callout.end + 2 : null;
  };
}

/** Write an Ask into a Sitting. Returns how to find the line where the answer should start. */
export async function insertAsk(
  app: App,
  file: TFile,
  question: string,
  sourceRef: Ref,
  opts: AskOptions = {},
): Promise<FindLine> {
  const ref = formatRef(sourceRef);
  let count = 1;
  const add = (data: string): string => {
    const { text } = appendAsk(data, question, ref, opts);
    count = twinsOf(asksInSection(text), { question: question.trim(), sourceRef: ref }).length;
    return text;
  };
  // Written from outside in the same moment: the file is read and written again as one step.
  if (!(await writeNote(app, file, add))) await app.vault.process(file, add);
  return answerLine(question.trim(), ref, count);
}

const FIRST_TRIES = 4;
const FIRST_PAUSE_MS = 150;

/**
 * Write an Ask into a Sitting whose `## Asked` section is still empty. True
 * when it wrote.
 *
 * The check and the write are ONE step, in the editor when the note is in one
 * and else in one `vault.process` call, because two things can try to fill a
 * brand-new Sitting at the same moment: the Seed, on the `create` event, and
 * the Draw, when the owner's first move of the day made the note.
 * Read-then-write would let both see an empty note and both place a question.
 *
 * Until 0.16.0 it went through the file, and Obsidian merged it into an editor
 * with unsaved letters: it stood in the middle of a word (5 of 6, 2026-12-25).
 * `isWrittenIn` is asked in that same step: whoever has begun to write has no
 * blank page any more, and nothing is put in.
 *
 * It asks `asksInSection`, not `parseAsks`: `Templates/Sitting.md` carries
 * the Closing move in as a written Ask under `## Closing`, so a Sitting is
 * born holding one and a note-wide check would never seed anything.
 */
export async function insertFirstAsk(
  app: App,
  file: TFile,
  question: string,
  sourceRef: Ref,
  opts: AskOptions = {},
  isWrittenIn: () => boolean = () => false,
): Promise<boolean> {
  for (let i = 1; i <= FIRST_TRIES; i++) {
    let wrote = false;
    const done = await writeNote(app, file, (data) => {
      wrote = asksInSection(data).length === 0 && !isWrittenIn();
      if (!wrote) return data;
      const view = openView(app, file);
      const cursor = view?.getMode() === 'source' ? view.editor.getCursor().line : undefined;
      return appendAsk(data, question, formatRef(sourceRef), { ...opts, ...(cursor === undefined ? {} : { cursor }) }).text;
    });
    if (done) return wrote;
    // Another program wrote the note in the same moment.
    await new Promise((resolve) => { window.setTimeout(resolve, FIRST_PAUSE_MS); });
  }
  return false;
}

/**
 * What marking did: the answer block's ref, or the one line to tell the owner
 * why it refused. Every refusal writes nothing at all.
 */
export type Marked = { kind: 'ok'; ref: Ref } | { kind: 'refused'; reason: string };

/** An answer as blocks.ts looks for it: its first paragraph, and where that is in the text of the moment. */
function answerIn(file: TFile, ask: Ask, original: string): [source: Parameters<typeof idLineOf>[1], find: FindAnswer] {
  return [{
    file, ref: refOf(file), text: stripBlockDecoration(original),
    selectionSnapshot: { selected: original.trim(), block: original, anchorFirst: true },
  }, (content) => {
    const starts = parseAsks(content)
      .filter((a) => a.question === ask.question && a.sourceRef === ask.sourceRef && a.firstParagraphText === original)
      .map((a) => a.firstParagraph?.start);
    // Asked twice and answered in the same words: only the place tells them apart.
    return (starts.length === 1 ? starts[0] : starts.find((s) => s === ask.firstParagraph?.start)) ?? null;
  }];
}

/** The line that would get the id if this answer were marked now, or null when it has one there, or cannot carry one. Writes nothing. */
export async function answerIdLine(app: App, file: TFile, ask: Ask): Promise<number | null> {
  return ask.firstParagraphText ? idLineOf(app, ...answerIn(file, ask, ask.firstParagraphText)) : null;
}

/**
 * Mark an Ask's answer done: give its first paragraph a block id and link it
 * `answers` -> source, in one write. Whatever Closing move the source calls for runs after
 * this, in the Interview (closing.ts#runClosing), beside the other thing that
 * happens once an answer is linked.
 */
export async function markAnswered(app: App, file: TFile, ask: Ask): Promise<Marked> {
  if (!ask.firstParagraph) return { kind: 'refused', reason: 'Nothing is written under this question yet. It stays open.' };
  const source = parseRef(ask.sourceRef);
  if (!source) return { kind: 'refused', reason: 'This Ask has no source link; it is malformed.' };
  let ref: Ref;
  try {
    if (!ask.firstParagraphText) return { kind: 'refused', reason: 'The answer changed. Put the cursor in it and try again.' };
    ref = await ensureSourceBlockId(app, ...answerIn(file, ask, ask.firstParagraphText), (text) => withAnswer(text, source));
  } catch (e) {
    return { kind: 'refused', reason: refusalLine(e) };
  }
  return { kind: 'ok', ref };
}
