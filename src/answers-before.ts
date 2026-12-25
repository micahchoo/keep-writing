// What the owner wrote to the same question before. See docs/guide.md, "Answer a question again".
//
// The question is asked anew in another note, and each earlier answer goes with it in a fold of Obsidian's own: closed, so
// that it does not speak first, and one press away. The words are copied, as a paragraph that is asked about is, so the two
// answers stand beside each other also when the old note is changed, moved or gone; the link leads to the old one, whose
// backlinks lead here. The old note is only read.
//
// Pure but for `answersBefore`, which finds them by the links that Obsidian has in its index: those of the property `answers`,
// and those of the questions themselves.

import type { App, TFile } from 'obsidian';
import { foldTitle, headingLines, standingAsks } from './asks';
import type { StandingAsk } from './asks';
import { withoutIds } from './blocks';
import { dayIn, isCopyName, isTemplate } from './daily';
import { answeredKeys } from './links';
import { textNow } from './note-write';
import { quotedIn } from './quoted-links';
import { keyOfRef, parseRef, refOf, stripBlockDecoration, virtualId } from './refs';
import type { Ref } from './refs';
import { isSitting } from './target';

/** A question as an answer is looked for. */
export interface Question {
  question: string;
  source: Ref;
  /** `Bank/x.md#^id`; null when the source is not in the vault. */
  key: string | null;
}

/** An answer that stands in another note. */
export interface AnswerBefore {
  ref: Ref;
  /** What the note is known by. */
  name: string;
  /** For the order: 2026-03-01, or empty when the note says none. */
  day: string;
  /** All of its words. Empty when only the note is known, or was looked at. */
  words: string;
  /** The one the owner pointed at. */
  isPointed: boolean;
}

/** The answer the owner pointed at. It can be one that was never finished, which no link names. */
export interface Pointed {
  file: TFile;
  /** The note as it was in the editor at the press. */
  document: string;
}

/** With more than these, a question asked every week would carry a year of answers. Others are links, and the oldest a number. */
const WITH_WORDS = 3;
const WITH_LINKS = 10;

const ID_AT_END = /(?:^|\s)\^([A-Za-z0-9-]+)\s*$/;

/** Pure: whether an Ask in `file` is this question. A line of a bank is one question, however it is worded; of a paragraph many are asked. */
export function isQuestion(app: App, ask: Pick<StandingAsk, 'question' | 'sourceRef'>, file: TFile, q: Question, bankFolder: string): boolean {
  const ref = parseRef(ask.sourceRef);
  if (!ref) return false;
  const key = keyOfRef(app, ref, file.path);
  const isSame = key === null || q.key === null ? key === q.key && ref.path === q.source.path && ref.blockId === q.source.blockId : key === q.key;
  return isSame && (key?.startsWith(`${bankFolder}/`) === true || ask.question === q.question);
}

/** The words of some lines, as they are quoted in another note: without ids, and each link leads where it led. */
const wordsOf = (app: App, lines: string[], file: TFile, into: TFile): string =>
  quotedIn(app, withoutIds(lines.join('\n')).replace(/^(?:[ \t]*\n)+/, ''), file, into);

/** Pure: the id by which a link finds an answer: the first in it, or that of its first words. */
function idIn(lines: string[], first: string): string {
  for (const line of lines) {
    const id = ID_AT_END.exec(line)?.[1];
    if (id) return id;
  }
  return virtualId(stripBlockDecoration(first));
}

/** What stands under the question in a piece, where it is a heading. */
export function underHeading(text: string, question: string): string[] | null {
  const lines = text.replace(/\r/g, '').split('\n');
  const is = headingLines(lines);
  const levelOf = (line: string): number => line.search(/\s/);
  const at = lines.findIndex((l, i) => is[i] && l.replace(/^#+\s+/, '').trim() === question);
  if (at < 0) return null;
  let end = at + 1;
  while (end < lines.length && !(is[end] && levelOf(lines[end] ?? '') <= levelOf(lines[at] ?? ''))) end++;
  return lines.slice(at + 1, end);
}

/** Every answer to this question in other notes than `into`, the oldest first. Only as many notes are read as words are shown from. */
export async function answersBefore(app: App, { sittingsFolder, bankFolder }: { sittingsFolder: string; bankFolder: string }, q: Question, into: TFile, pointed: Pointed | null = null): Promise<AnswerBefore[]> {
  const dayOf = dayIn(app, sittingsFolder);
  const isBank = q.key?.startsWith(`${bankFolder}/`) === true;
  const out: AnswerBefore[] = [];
  // Until 0.18.0 an answer that was never finished was not found: no property names it, and only its question has the link.
  const asks = (file: TFile): boolean => q.source.blockId !== undefined && isSitting(file, sittingsFolder)
    && !!app.metadataCache.getFileCache(file)?.links?.some(({ link }) => {
      const ref = link.endsWith(`#^${q.source.blockId ?? ''}`) ? parseRef(link) : null;
      return ref !== null && keyOfRef(app, ref, file.path) === q.key;
    });
  const saysAnswer = (file: TFile): boolean => q.key !== null && answeredKeys(app, file).includes(q.key);
  const notes = app.vault.getMarkdownFiles()
    .filter((file) => file.path !== into.path && (file.path === pointed?.file.path
      || (q.key !== null && !isCopyName(file.basename) && !isTemplate(app, file.path) && (saysAnswer(file) || asks(file)))))
    .map((file) => {
      const isDay = isSitting(file, sittingsFolder);
      const said: unknown = app.metadataCache.getFileCache(file)?.frontmatter?.['date'];
      return { file, isDay, day: isDay ? dayOf(file) : typeof said === 'string' ? said.slice(0, 10) : '' };
    })
    .sort((a, b) => (a.day === b.day ? b.file.path.localeCompare(a.file.path) : a.day < b.day ? 1 : -1));
  for (const { file, isDay, day } of notes) {
    const isPointed = file.path === pointed?.file.path;
    // A daily note in folders of years and months has a name that says nothing: 05.
    const name = !isDay || /\d{4}|\D{4}/.test(file.basename) ? file.basename : day;
    const noteOnly: AnswerBefore = { ref: refOf(file), name, day, words: '', isPointed };
    if (isBank && !isPointed && saysAnswer(file) && out.filter((a) => a.words).length >= WITH_WORDS) {
      out.push(noteOnly);
      continue;
    }
    // Gone in this moment: then it says nothing.
    const text = isPointed ? pointed.document : await textNow(app, file).catch(() => '');
    const lines = text.replace(/\r/g, '').split('\n');
    const add = (answer: string[], first = answer.join('\n').trim().split(/\n[ \t]*\n/)[0] ?? ''): void => {
      const words = wordsOf(app, answer, file, into);
      if (words) out.push({ ref: refOf(file, idIn(answer, first)), name, day, words, isPointed });
    };
    const asks = standingAsks(text).filter((a) => a.firstParagraph && isQuestion(app, a, file, q, bankFolder));
    // The last one in a note was asked last.
    for (const { answer, firstParagraphText } of asks.reverse()) add(lines.slice(answer.start, answer.end), firstParagraphText);
    if (asks.length || isDay) continue;
    const under = underHeading(text, q.question);
    if (under) add(under);
    // Its heading was changed. The link that says it answers a line of a bank is still true.
    else if (isBank) out.push(noteOnly);
  }
  return out.reverse();
}

/** Pure: the lines that carry them in a question, each a fold that is closed. They read from the oldest down to the new answer below. */
export function foldsOf(answers: AnswerBefore[]): string[] {
  const others = answers.filter((a) => a.words && !a.isPointed);
  const here = answers.filter((a) => a.words && a.isPointed).slice(-WITH_WORDS);
  const more = WITH_WORDS - here.length;
  const read = answers.filter((a) => here.includes(a) || (more > 0 && others.slice(-more).includes(a)));
  const rest = answers.filter((a) => !read.includes(a));
  const folds = read.map((a) => [foldTitle([a]), ...a.words.split('\n')]);
  const left = rest.length - WITH_LINKS;
  if (rest.length) folds.unshift([foldTitle(rest.slice(-WITH_LINKS)), `Only the links are here. Open a note to read it.${left > 0 ? ` ${left} older ${left === 1 ? 'one is' : 'ones are'} not named.` : ''}`]);
  return folds.flatMap((fold, i) => [...(i ? ['>'] : []), ...fold.map((line) => `> > ${line}`.trimEnd())]);
}
