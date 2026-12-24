// The way back from a graduation: the words of a Piece go back under their
// questions in the daily note, and the vault is as if the thread had not left,
// with all that was written since kept. See CONTEXT.md, "Take back". What the
// notes become is take-back-plan.ts's; this finds them and writes them.
//
// A note loses words, or goes to the trash, only when the link in a daily
// note's record names it, and it has an id that left that note. Nothing is
// taken for a Piece because it reads like one: until 2026-12-23 a daily note's
// conflict copy, a note that quoted one line, and a backup of the Piece were.
//
// The order of the writes:
// 1. the daily note gets the words, and its record says that they are back; it
//    is read back from disk: now the words are twice;
// 2. links in other notes follow; at every moment each of them finds its words;
// 3. the Piece goes to the trash, or is left with what did not go back;
// 4. the record forgets the Piece.
// Stopped before 4, the record says so. Taking it back again goes on from
// there, if the Piece still reads as it did when its words were copied.

import type { App, TFile } from 'obsidian';
import { parseAsks } from './asks';
import { linksIn, relinked } from './graduation';
import { GRADUATED, RECORD, keyOf, likenessOf, partsOf, pathIn, recordIn } from './graduation-record';
import type { GraduationRecord, OutPiece } from './graduation-record';
import { rewriteBodyLinks, rewriteLinks } from './link-text';
import { ANSWERS } from './links';
import { WHOLE, notSaved, openViews, standsNow, staysWritten, writeNote } from './note-write';
import { sittingName } from './paragraphs';
import { listOf, readProperties, withProperty } from './properties';
import { refOf } from './refs';
import { Refused } from './refusal';
import { headingsIn } from './piece-sections';
import { finished, howMuch, linksBack, restOf, takenBack } from './take-back-plan';
import type { Homes, LinkCount, Place, Since, TakenBack } from './take-back-plan';

/** A Piece that can go back, and the daily note it came from. */
export interface Graduate {
  daily: TFile;
  /** Null when its words are back and the note is gone: only the record is left to do. */
  piece: TFile | null;
  /** The title it got when it graduated. Two Pieces can be in one note since. */
  title: string;
  /** Which of the record it is. */
  key: string;
  /** The same in a copy of the daily note. */
  likeness: string;
  /** The path the record names it by. */
  link: string;
  /** Its words are back already: taking it back was stopped before the end. */
  done: boolean;
}

/** What taking one back would do, for the owner to read first. */
export interface TakeBackPlan {
  graduate: Graduate;
  /** What it does besides putting back what graduation moved. Empty: nothing to ask about. */
  more: string[];
  /** What to call it, for the owner. */
  called: string;
  /** Both notes as they were read. */
  pieceText: string;
  dailyText: string;
}

export interface TakeBackDone {
  /** What to tell the owner. */
  said: string;
  first: TakenBack['first'];
}

/** What to call it: by the note it is in, which the owner may have renamed. */
export const nameOf = ({ piece, title }: Graduate): string => piece?.basename ?? title;

const fileAt = (app: App, link: string, source: TFile): TFile | null => app.metadataCache.getFirstLinkpathDest(link, source.path);
const propertiesOf = (app: App, file: TFile): Record<string, unknown> => app.metadataCache.getFileCache(file)?.frontmatter ?? {};
const recordOf = (app: App, file: TFile): GraduationRecord | null => recordIn(propertiesOf(app, file)[RECORD]);

const GONE = (names: string[]): string => {
  const [are, it, name] = names.length === 1 ? ['is', 'it', 'its old name'] : ['are', 'them', 'their old names'];
  return `${names.map((n) => `“${n}”`).join(', ')} ${are} not in the vault under ${name}. If you deleted ${it}, put ${it} back from the trash first. If you renamed or moved ${it} outside Obsidian, undo that first. Then take ${it} back.`;
};
const EARLIER = (name: string, daily: string): string => `“${name}” graduated from ${daily}, but ${daily} does not hold its questions: an earlier version of keep-writing did not keep them, or the property ${RECORD} was deleted. Move the words back by hand.`;
const IN_ANOTHER = (name: string, daily: string): string => `The questions of “${name}” are kept in another daily note. Open “${daily}” and take it back from there.`;
const NOTHING = 'Nothing graduated from or to this note. Open the daily note a piece came from, or the piece.';
const NO_RECORD = (name: string): string => `No daily note says that it graduated to “${name}”, so nothing was changed. When a graduation is stopped halfway, or a sync puts an older daily note back, the words are in both. If they all stand in the daily note, you can delete “${name}” by hand.`;
const TWO = (name: string, notes: string[]): string => `${notes.map((n) => `“${n}”`).join(' and ')} both say that they graduated to “${name}”. Delete the property ${RECORD} in the one that is a copy, then try again.`;
const MERGED = (name: string, daily: string): string => `“${name}” was merged into ${daily}, so its words stand there already, under their questions as headings. Nothing was changed, and there is nothing to take back. Write on there, or put the words where you want them by hand.`;
const BROKEN = (daily: string): string => `The property ${RECORD} in ${daily} cannot be read: it was changed by hand, or by another program. Nothing was changed. Put it back as it was, or move the words back by hand.`;

/** What one daily note says is out, or is not finished. */
const graduatesIn = (app: App, daily: TFile, record: GraduationRecord | null): Graduate[] => {
  const one = (done: boolean) => (out: OutPiece): Graduate => ({ daily, piece: fileAt(app, pathIn(out.piece), daily), title: out.title, key: keyOf(out), likeness: likenessOf(out), link: pathIn(out.piece), done });
  return record ? [...record.pieces.map(one(false)), ...(record.done ?? []).map(one(true))] : [];
};

/**
 * What can be taken back from the note the owner is in: the Pieces of a daily
 * note, or those in this note. Refuses, with the reason, when there is nothing.
 */
export async function graduatesOf(app: App, active: TFile): Promise<Graduate[]> {
  const text = await app.vault.read(active);
  const own = readProperties(text);
  const record = recordIn(own[RECORD]);
  if (own[RECORD] !== undefined && !record) throw new Refused(BROKEN(active.basename));
  const notes = app.vault.getMarkdownFiles();
  const elsewhere = notes.filter((f) => f.path !== active.path).flatMap((f) => graduatesIn(app, f, recordOf(app, f)));
  const mine = graduatesIn(app, active, record);
  const found = mine.length ? mine.filter((g) => g.piece || g.done) : elsewhere.filter((g) => g.piece?.path === active.path);
  for (const g of found) {
    // A sync tool's second copy of the daily note has the record too, and nothing says for certain which is the copy.
    const same = elsewhere.filter((o) => o.likeness === g.likeness && o.piece?.path === g.piece?.path && o.daily.path !== g.daily.path);
    if (same.length) throw new Refused(TWO(nameOf(g), [g, ...same].map((o) => o.daily.basename)));
  }
  if (found.length) return found;
  if (mine.length) throw new Refused(GONE(mine.map((g) => g.title)));

  const first = listOf(own[GRADUATED]).map(String)[0];
  if (first !== undefined) {
    const name = pathIn(first).replace(/^.*\//, '');
    const holder = elsewhere.find((g) => g.link === pathIn(first));
    throw new Refused(holder ? IN_ANOTHER(name, holder.daily.basename) : EARLIER(name, active.basename));
  }
  const from = notes.find((f) => listOf(propertiesOf(app, f)[GRADUATED]).some((v) => fileAt(app, pathIn(String(v)), f)?.path === active.path));
  if (from) throw new Refused(propertiesOf(app, from)[RECORD] !== undefined && !recordOf(app, from) ? BROKEN(from.basename) : EARLIER(active.basename, from.basename));
  // A note with questions in it is a daily note, whatever it answers.
  throw new Refused(own[ANSWERS] === undefined || parseAsks(text).length > 0 ? NOTHING : NO_RECORD(active.basename));
}

/** Whether the menu of a note shows it, without reading a file. */
export function canTakeBack(app: App, file: TFile): boolean {
  const all = (record: GraduationRecord | null): OutPiece[] => (record ? [...record.pieces, ...(record.done ?? [])] : []);
  return all(recordOf(app, file)).length > 0
    || app.vault.getMarkdownFiles().some((daily) => all(recordOf(app, daily)).some((out) => fileAt(app, pathIn(out.piece), daily)?.path === file.path));
}

// ---------------------------------------------------------------------------
// The plan, and the act

const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const listed = (all: string[]): string => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`);
const SHOWN = 3;
const quoted = (names: string[]): string =>
  listed([...names.slice(0, SHOWN).map((n) => `“${n}”`), ...(names.length > SHOWN ? [`${names.length - SHOWN} more`] : [])]);

/** Links that name the Piece, and not a paragraph in it. */
interface Others {
  links: number;
  notes: string[];
}

/** Pure: what happens to the Piece and to links, as lines to read. */
function restLines(piece: string, stays: string[], isForGood: boolean, others: Others, canvases: string[]): string[] {
  const lines: string[] = [];
  const goes = stays.length === 0 && !isForGood;
  if (stays.length) lines.push(`“${piece}” stays in the vault, with ${listed(stays)}. Without that, it would ${isForGood ? 'be left for you to delete' : 'go to the trash'}.`);
  else if (isForGood) lines.push(`Obsidian is set to delete files for good, so “${piece}” is left in the vault, with a second copy of the words. Delete it by hand when you have looked at both.`);
  if (others.links) lines.push(`${count(others.links, 'link')} in ${quoted(others.notes)} ${others.links === 1 ? 'names' : 'name'} “${piece}” or a heading in it, not a paragraph that goes back. ${others.links === 1 ? 'It is' : 'They are'} not changed${goes ? ', and will not find it' : ''}.`);
  if (canvases.length && goes) lines.push(`${quoted(canvases)} ${canvases.length === 1 ? 'shows' : 'show'} “${piece}”. A canvas is not changed, so that card will be empty.`);
  return lines;
}

/** Pure: what happens in the daily note besides the graduation itself. */
function wordLines(piece: string, daily: string, { written, headings, fewer, unanswered, atTheEnd }: Since): string[] {
  const lines: string[] = [];
  if (written) {
    const [were, they] = written.paragraphs === 1 ? ['was', 'It goes'] : ['were', 'They go'];
    lines.push(`${howMuch(written)} in “${piece}” ${were} written or changed since it graduated. ${they} back to ${daily} too: “${written.begin}”`);
  }
  if (headings.length) lines.push(`${quoted(headings)} ${headings.length === 1 ? 'is a heading' : 'are headings'} that did not leave ${daily}. ${headings.length === 1 ? 'It goes' : 'They go'} back with the answer, and so do the words below.`);
  if (fewer) lines.push(`${count(fewer.left, 'paragraph')} left ${daily}, and ${fewer.back} ${fewer.back === 1 ? 'goes' : 'go'} back: some were joined, deleted or moved in “${piece}”.`);
  for (const question of unanswered) lines.push(`“${question}” goes back without an answer: “${piece}” has no words under it any more.`);
  if (atTheEnd) lines.push(`The place it left in ${daily} is gone, so it goes to the end of the note.`);
  return lines;
}

/** Both notes, when there are two. */
type Both = Graduate & { piece: TFile };
const hasPiece = (g: Graduate): g is Both => g.piece !== null;

/** Whether a link path in a note names the Piece. */
const namesPiece = (app: App, piece: TFile, source: TFile) => (path: string): boolean => fileAt(app, path, source)?.path === piece.path;

function placeOf(app: App, graduate: Both): Place {
  const { daily, piece } = graduate;
  const isDaily = (path: string): boolean => fileAt(app, path, daily)?.path === daily.path;
  return { link: refOf(daily).path, name: daily.basename, piece: refOf(piece).path, dayOf: (name) => sittingName(name).date, isPiece: namesPiece(app, piece, piece), isDaily };
}

/** The links another note has to what went back, changed. */
function backIn(app: App, homes: Homes, graduate: Both, file: TFile, counted?: LinkCount) {
  const { daily } = graduate;
  return linksBack(homes, refOf(file).path, namesPiece(app, graduate.piece, file), (path) => fileAt(app, path, file)?.path === daily.path, counted);
}

function notesLinking(app: App, graduate: Both): TFile[] {
  const { daily, piece } = graduate;
  return app.vault.getMarkdownFiles().filter((file) => {
    if (file.path === daily.path || file.path === piece.path) return false;
    const { links, record } = linksIn(app, file);
    const isPiece = namesPiece(app, piece, file);
    return record || links.some((link) => isPiece(link.split('#')[0] ?? ''));
  });
}

/** Links that will not follow, in the notes that have them. What this plugin writes in a daily note's properties is not a link somebody made. */
async function othersLinking(app: App, homes: Homes, graduate: Both, dailyText: string): Promise<Others> {
  const others: Others = { links: 0, notes: [] };
  const look = (file: TFile, text: string): void => {
    const counted: LinkCount = { others: 0 };
    const { yaml, body } = partsOf(text);
    const own = yaml && [RECORD, GRADUATED].reduce((y, key) => withProperty(y, key, undefined), yaml);
    const link = backIn(app, homes, graduate, file, counted);
    rewriteLinks(own, link);
    rewriteBodyLinks(body, link);
    others.links += counted.others;
    if (counted.others) others.notes.push(file.basename);
  };
  look(graduate.daily, dailyText);
  for (const file of notesLinking(app, graduate)) look(file, await app.vault.read(file));
  return others;
}

async function canvasesShowing(app: App, piece: TFile): Promise<string[]> {
  const names: string[] = [];
  for (const file of app.vault.getFiles()) {
    if (file.extension === 'canvas' && (await app.vault.cachedRead(file)).includes(JSON.stringify(piece.path))) names.push(file.basename);
  }
  return names;
}

/**
 * Whether a deleted file is gone for good: "Deleted files" in Obsidian's
 * settings. No public name gives that setting. When it cannot be read, the
 * answer is yes, and then nothing is deleted.
 */
function deletesForGood(app: App): boolean {
  const { vault } = app as unknown as { vault: { getConfig?: (key: string) => unknown } };
  return typeof vault.getConfig !== 'function' || vault.getConfig('trashOption') === 'none';
}

const READ_OTHERWISE = (name: string, line: string): string => `Obsidian and keep-writing do not read the headings of “${name}” alike, first at “${line}”, so it is not certain where an answer ends. Nothing was changed. Put an empty line above and below the code, list, quote or HTML before it, then try again.`;
const INDEX_WAIT = 100;
const INDEX_TRIES = 20;

/**
 * Where an answer ends is decided by headings, and those are read here from the
 * text. Obsidian's index is the second reader: unless both have the same
 * headings on the same lines, nothing is moved. The index can be behind, so it
 * gets a moment.
 */
async function readAlike(app: App, piece: TFile, text: string): Promise<void> {
  const { yaml, body } = partsOf(text);
  const lines = text.split('\n');
  const lineAt = (at: number): number => text.slice(0, yaml.length + at).split('\n').length - 1;
  const ours = headingsIn(body).map(({ at, level }): [number, number] => [lineAt(at), level]);
  for (let i = 1; ; i++) {
    const theirs = (app.metadataCache.getFileCache(piece)?.headings ?? []).map((h): [number, number] => [h.position.start.line, h.level]);
    const n = [...Array(Math.max(ours.length, theirs.length)).keys()].find((k) => String(ours[k]) !== String(theirs[k]));
    if (n === undefined) return;
    if (i === INDEX_TRIES) throw new Refused(READ_OTHERWISE(piece.basename, lines[Math.min(ours[n]?.[0] ?? Infinity, theirs[n]?.[0] ?? Infinity)]?.trim() ?? ''));
    await new Promise((r) => { window.setTimeout(r, INDEX_WAIT); });
  }
}

/** Read both notes and say what would happen. Refuses when it cannot be done. Writes nothing. */
export async function planTakeBack(app: App, graduate: Graduate): Promise<TakeBackPlan> {
  if (!hasPiece(graduate)) return { graduate, more: [], called: graduate.title, pieceText: '', dailyText: '' };
  const { daily, piece, key, done } = graduate;
  if (piece.path === daily.path) throw new Refused(MERGED(graduate.title, daily.basename));
  const [dailyText, pieceText] = [await app.vault.read(daily), await app.vault.read(piece)];
  await readAlike(app, piece, pieceText);
  const place = placeOf(app, graduate);
  const more: string[] = [];
  let part: { homes: Homes; stays: string[]; called: string; daily: string };
  if (done) {
    const rest = restOf(dailyText, pieceText, piece.basename, key, place);
    if (!rest) return { graduate, more: [], called: graduate.title, pieceText, dailyText };
    part = { ...rest, daily: dailyText };
  } else {
    const back = takenBack(dailyText, pieceText, piece.basename, key, place);
    more.push(...wordLines(piece.basename, daily.basename, back.since));
    part = { homes: back.homes, stays: back.since.stays, called: back.since.called, daily: back.daily };
  }
  const others = await othersLinking(app, part.homes, graduate, part.daily);
  more.push(...restLines(piece.basename, part.stays, deletesForGood(app), others, await canvasesShowing(app, piece)));
  return { graduate, more, called: part.called, pieceText, dailyText };
}

/** The Piece does not read as it did when the owner agreed: plan again. */
export class PieceChanged extends Error {}

const NOT_KEPT = (daily: string): string => `${daily} was being written by another program, so nothing was taken back. Try again.`;
const NOT_SURE = (piece: string, daily: string): string => `Another program wrote ${daily} while the words went back into it, so it is not certain that they all stand there. “${piece}” is still there too, with all its words. Compare the two notes before you delete one.`;
const IN_THE_TRASH = (piece: string, daily: string): string => `Another program put an older ${daily} back while “${piece}” went to the trash, so the words are only in the trash now. Put “${piece}” back from the trash, then take it back again.`;
const TRIES = 4;

type Back = Pick<TakenBack, 'left' | 'homes' | 'first'> & {
  stays: string[];
  /** Whether a text of the daily note has the words back. */
  stand: (daily: string) => boolean;
};
const NOWHERE: TakenBack['first'] = { id: null, excerpt: '' };

/** Do what the plan says. Throws `PieceChanged`, having written nothing, when the Piece was written in since. */
export async function takeBack(app: App, { graduate, called, pieceText, dailyText }: TakeBackPlan): Promise<TakeBackDone> {
  const { daily } = graduate;
  if (!hasPiece(graduate)) return { said: `“${graduate.title}” is back in ${daily.basename}.${await forget(app, graduate)}`, first: NOWHERE };
  const { piece, key } = graduate;
  const place = placeOf(app, graduate);
  const name = piece.basename;
  if (await app.vault.read(piece) !== pieceText) throw new PieceChanged();

  let done: Back;
  if (graduate.done) {
    const rest = restOf(await app.vault.read(daily), pieceText, name, key, place);
    if (!rest) return { said: `“${graduate.title}” is back in ${daily.basename}. “${name}” holds none of its words any more, so it is left as it is.${await forget(app, graduate)}`, first: NOWHERE };
    done = { ...rest, first: NOWHERE, stand: (text) => restOf(text, pieceText, name, key, place) !== null };
  } else {
    done = await wordsBack(app, graduate, pieceText, dailyText, place);
  }

  const back = `“${called}” is back in ${daily.basename}.`;
  const unlinked: string[] = [];
  for (const file of notesLinking(app, graduate)) {
    if (!(await relinked(app, file, (text) => rewriteLinks(text, backIn(app, done.homes, graduate, file))))) unlinked.push(file.basename);
  }
  // A link that still names the Piece needs it.
  if (unlinked.length) return { said: `${back} The links to it in ${quoted(unlinked)} could not be saved, so “${name}” is still there. Take it back again to finish.`, first: done.first };
  // Changing links takes time, and a sync can put an older daily note back in it: then the piece has the only words.
  if (!(await standsNow(app, daily, done.stand))) throw new Refused(NOT_SURE(name, daily.basename));
  const { path } = piece;
  const { said, ended } = await pieceAway(app, piece, pieceText, done, daily.basename);
  // The trash takes some milliseconds, and nothing can hold a sync back in them. Then the owner has to know where the words are.
  if (!app.vault.getFileByPath(path) && !(await standsNow(app, daily, done.stand))) return { said: IN_THE_TRASH(name, daily.basename), first: NOWHERE };
  return { said: `${back} ${said}${ended ? await forget(app, graduate) : ''}`, first: done.first };
}

/** The third write: what becomes of the Piece. `ended` when nothing is left to do for it. */
async function pieceAway(app: App, piece: TFile, pieceText: string, { left, stays }: Back, daily: string): Promise<{ said: string; ended: boolean }> {
  const name = piece.basename;
  const written = { said: `“${name}” was written in at that moment, so it is still there, with all its words. Compare the two notes, then delete it by hand.`, ended: true };
  if (openViews(app, piece).some((view) => view.getViewData() !== pieceText.replace(/\r\n/g, '\n') && view.getViewData() !== pieceText)) return written;
  try {
    if (left === null) {
      if (await app.vault.read(piece) !== pieceText) return written;
      if (deletesForGood(app)) return { said: `“${name}” is still there, because Obsidian is set to delete files for good. You can delete it by hand.`, ended: true };
      await app.fileManager.trashFile(piece);
      return { said: 'The piece is in the trash.', ended: true };
    }
    const wrote = await writeNote(app, piece, (text) => {
      if (text !== pieceText) throw new PieceChanged();
      return left;
    }, WHOLE);
    return wrote ? { said: `“${name}” stays, with ${listed(stays)}.`, ended: true } : written;
  } catch (e) {
    if (e instanceof PieceChanged) return written;
    return { said: `“${name}” is still there: ${notSaved(piece, e).message}. Its words are in ${daily} too. Take it back again to finish.`, ended: false };
  }
}

/** The last write: the record forgets the Piece. Says so when that could not be saved; else nothing. */
async function forget(app: App, { daily, key }: Graduate): Promise<string> {
  return await relinked(app, daily, (text) => finished(text, key)) ? '' : ` The property ${RECORD} in ${daily.basename} could not be saved. Take it back again to finish.`;
}

/** Pure: whether every line of these words is in the text. The owner can be typing in one: then it is there with letters between. */
export function hasLines(text: string, words: string[]): boolean {
  const lines = text.split(/\r?\n/);
  const there = new Set(lines);
  const within = (line: string, longer: string): boolean => {
    let at = 0;
    for (const c of longer) if (c === line[at]) at++;
    return at >= line.length;
  };
  return words.flatMap((w) => w.split(/\r?\n/)).every((line) => there.has(line) || lines.some((l, i) => within(line, l + (lines[i + 1] ?? ''))));
}

/** The first write: the words are in the daily note, on disk, before anything else is touched. */
async function wordsBack(app: App, { daily, piece, key }: Both, pieceText: string, dailyText: string, place: Place): Promise<Back> {
  let result: TakenBack | null = null;
  let wrote = false;
  const holds = (text: string): boolean => {
    const record = recordIn(readProperties(text)[RECORD]);
    return !!result && !!record && !record.pieces.some((p) => keyOf(p) === key) && hasLines(text, result.words);
  };
  for (let i = 0; i < TRIES; i++) {
    try {
      const written = await writeNote(app, daily, (text) => {
        // Another program is in the middle of writing it: the rest would never come back.
        if (text.length < dailyText.length && dailyText.startsWith(text)) throw new Refused(NOT_KEPT(daily.basename));
        result = takenBack(text, pieceText, piece.basename, key, place);
        return result.daily;
      }, WHOLE);
      wrote ||= written;
      if (written && await staysWritten(app, daily, holds)) {
        const { left, homes, first, since } = result as unknown as TakenBack;
        return { left, homes, first, stays: since.stays, stand: holds };
      }
    } catch (e) {
      // "Nothing was changed" is not true any more after the first write.
      throw wrote ? new Refused(NOT_SURE(piece.basename, daily.basename)) : notSaved(daily, e);
    }
  }
  throw new Refused(wrote ? NOT_SURE(piece.basename, daily.basename) : NOT_KEPT(daily.basename));
}
