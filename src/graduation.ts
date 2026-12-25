// Graduation: a Thread leaves its Sitting and becomes a Piece. See CONTEXT.md,
// "Graduation". The way back is take-back.ts.
//
// The owner's words move verbatim, block ids and all, so every answer keeps its
// address; one that has no id gets one, where Finish would put it. Each Ask callout becomes a heading: the question, or one the owner
// chose. Those are the plugin's own lines, the one kind of body text it may
// write, and nothing the owner wrote is reworded. The Sitting stays as the
// day's record, minus what left it; it names the Pieces in `graduated`, and
// keeps the callouts in `graduated-asks` (graduation-record.ts).
//
// Obsidian updates links when a FILE is renamed, never when text moves between
// notes. So every link to a moved block is retargeted here: in the Pieces, in
// what is left of the Sitting, and in any other note whose metadata names one.
//
// The order of the writes is what makes a stop between any two of them safe:
// 1. the Pieces are made, and read back from disk: now the words are twice;
// 2. the Sitting gives up the words and gets the record, in one change;
// 3. links in other notes follow.
// Stopped after 1, the Pieces are copies that no record names: graduating again
// with the same titles goes on from there, and only a person removes them.
// Stopped after 2, a link still names the Sitting, and Take back makes it right
// by bringing the words back.
// Nothing is deleted here. Until 0.11.0 a failure moved the new Pieces to the
// trash, whatever had been written into them by then.

import { normalizePath } from 'obsidian';
import type { App, TFile } from 'obsidian';
import { answerIdLine, parseAsks, sameAsks, wholeAsks } from './asks';
import type { Ask } from './asks';
import { ID_AT_END, RECORD, anchored, eolOf, idsOf, inEol, isCrlf, lineStarts, movedBy, partsOf, pathIn, placed, recordIn, retarget, stretchOf, takesIn, wholeYaml, yamlWithout } from './graduation-record';
import type { GraduationRecord, OutAsk, OutPiece, Spelled } from './graduation-record';
import { blockOf, rewriteBodyLinks, rewriteLinks } from './link-text';
import { ANSWERS } from './links';
import { WHOLE, notSaved, standsNow, staysWritten, writeNote } from './note-write';
import { sittingName } from './paragraphs';
import { headingsIn, paragraphsIn } from './piece-sections';
import { listOf, readProperties, withProperty } from './properties';
import { formatRef, parseRef, refOf, virtualId } from './refs';
import { Refused } from './refusal';
import { threadSections } from './threads';
import type { Thread } from './threads';

export interface PieceChoice {
  thread: Thread;
  title: string;
  /** A Writing folder other than the Sittings folder. */
  folder: string;
  /** One per section, in order. A blank or missing one keeps the question. */
  headings?: string[];
}

export interface Graduated {
  pieces: TFile[];
  /** Those with a block id: without one, nothing says later which words are theirs. */
  canGoBack: TFile[];
  /** Notes with a link to the words that could not be saved. */
  unlinked: string[];
}

const NO_TITLE = 'Give each Piece a title.';
const SAME_TITLE = 'Two Pieces cannot share a title in one folder.';
const MOVED = (day: string) => `${day} changed at that moment, so its words did not leave it.`;
const CHANGED = 'The Sitting changed while you were choosing. Nothing was graduated; try again.';
const NOT_OURS = `This note has a property named ${RECORD} that keep-writing cannot read, so nothing was graduated. Rename or delete it, then try again.`;
const UNCLOSED = (question: string) => `The answer to “${question}” begins a code block, a comment, a formula or HTML and does not end it, so the next question would be read as a part of it. Nothing was graduated. End it, then graduate again.`;
const taken = (name: string, folder: string) => `A note called "${name}" is already in ${folder}. Choose another title.`;
const unfinished = (name: string, folder: string) => `An unfinished copy called "${name}" is in ${folder}, from a graduation that was stopped. Your daily note has all its words. Delete the copy, or choose another title.`;
const notMade = (name: string, why: string, there: boolean) => `"${name}" could not be saved: ${why}. Your daily note still has all its words.${there ? ` The "${name}" that is there now is an unfinished copy. Delete it before you try again.` : ''}`;
const halfway = (names: string[], why: string) => `${why} ${names.map((n) => `"${n}"`).join(' and ')} ${names.length === 1 ? 'is a copy' : 'are copies'}: your daily note still has all the words. Press Graduate again to go on, or delete ${names.length === 1 ? 'the copy' : 'the copies'} by hand.`;

/** What a file name cannot hold, on any system Obsidian runs on, or in a link. */
const NOT_IN_A_FILE_NAME = /[\\/:*?"<>|#^[\]]/g;

/** Pure: the file name a title is saved under. The title property keeps it whole. */
export function fileNameOf(title: string): string {
  return title.replace(NOT_IN_A_FILE_NAME, ' ').replace(/\s+/g, ' ').trim();
}

/** Two ways of writing one ref, compared as the vault would. */
function sameRef(a: string, b: string): boolean {
  const ra = parseRef(a);
  const rb = parseRef(b);
  return !!ra && !!rb && formatRef(ra) === formatRef(rb);
}

/** Pure: where a Piece with this title goes. */
export const pathOf = (folder: string, title: string): string => normalizePath(`${folder}/${fileNameOf(title.trim())}.md`);

interface Planned {
  name: string;
  folder: string;
  path: string;
  /** The whole note: its properties, then the sections. */
  text: string;
  out: OutPiece;
}

export interface GraduationPlan {
  pieces: Planned[];
  /** What is left of the Sitting. */
  sitting: string;
  moved: Map<string, string>;
}

export interface SittingNote {
  /** Its path as a link names it. */
  link: string;
  date: string | null;
  /** Whether a link path, written in this note, names it. */
  isHere: (linkPath: string) => boolean;
}

/** One link to a block that moves: which, in what note, and how it was written. */
export interface Seen {
  id: string;
  /** Empty for the Sitting. */
  note: string;
  path: string;
}

/** Pure: every link in a text to one of these ids of the Sitting. */
export function linksTo(text: string, note: string, ids: Set<string>, namesSitting: (linkPath: string) => boolean): Seen[] {
  const seen: Seen[] = [];
  rewriteLinks(text, ({ path, sub, markdown }) => {
    const id = /^#\^/.test(sub) ? blockOf(sub) : null;
    if (!markdown && path && id && ids.has(id) && namesSitting(path.trim())) seen.push({ id, note, path });
    return null;
  });
  return seen;
}

/** Pure: how the links to each id were written, where that was not the full path. */
function spelledOf(seen: Seen[], ids: string[], full: string): Record<string, Spelled> | undefined {
  const out: Record<string, Spelled> = {};
  for (const id of ids) {
    const all = seen.filter((s) => s.id === id);
    const forms = new Set(all.map((s) => s.path));
    const [only] = forms;
    if (only === undefined || (forms.size === 1 && only === full)) continue;
    if (forms.size === 1) {
      out[id] = only;
      continue;
    }
    const byNote: Record<string, string[]> = {};
    for (const s of all) (byNote[s.note] ??= []).push(s.path);
    out[id] = byNote;
  }
  return Object.keys(out).length ? out : undefined;
}

export const idsIn = (text: string): string[] => text.split('\n').flatMap((line) => ID_AT_END.exec(line)?.[1] ?? []);

/** An id for these words, the same each time: a graduation that was stopped finds its own copy by its text. */
function idFor(words: string, taken: Set<string>): string {
  for (let n = 0; ; n++) {
    const id = virtualId(`${words} ${n}`).slice(-6);
    if (taken.has(id)) continue;
    taken.add(id);
    return id;
  }
}

/**
 * Pure: the Pieces and what is left of the Sitting. `elsewhere` finds the links
 * other notes have to a set of ids. `idLines` has the line that gets an id, for
 * each answer that has none and can carry one: by its ids alone a Piece is
 * known again when it is taken back.
 */
export function planGraduation(snapshot: string, choices: PieceChoice[], note: SittingNote, elsewhere: (ids: Set<string>) => Seen[] = () => [], idLines: Map<Ask, number> = new Map()): GraduationPlan {
  const held = readProperties(snapshot)[RECORD];
  const record = recordIn(held);
  if (held !== undefined && held !== null && !record) throw new Refused(NOT_OURS);
  const { yaml, body } = partsOf(snapshot);
  const eol = eolOf(snapshot);
  const starts = lineStarts(snapshot);
  const answersNow = listOf(readProperties(snapshot)[ANSWERS]).map(String);

  const earlier = record?.pieces ?? [];
  const taken = new Set([...idsIn(snapshot), ...[...earlier, ...record?.done ?? []].flatMap(idsOf)]);
  const home = backFrom(earlier, note.link);

  const before = placed(body, earlier.flatMap((p) => p.asks));
  /** The questions that are out and would stand here. */
  const outAt = (offset: number): OutAsk[] => before.filter((b) => b.at === offset - yaml.length).map((b) => b.ask);

  // Decide everything before writing anything.
  const moved = new Map<string, string>();
  const drafts = choices.map((choice) => {
    const title = choice.title.trim();
    const name = fileNameOf(title);
    if (!name) throw new Refused(NO_TITLE);
    const path = pathOf(choice.folder, title);
    const link = path.replace(/\.md$/, '');
    const sections = threadSections(snapshot, choice.thread);
    const asks = choice.thread.asks.map((ask, i) => {
      const stretch = stretchOf(snapshot, ask, starts);
      const idLine = idLines.get(ask);
      if (idLine !== undefined) {
        const from = stretch.from + stretch.callout.length + stretch.lead.length;
        const end = (starts[idLine + 1] ?? snapshot.length) - (/\r?\n$/.exec(snapshot.slice(starts[idLine], starts[idLine + 1]))?.[0].length ?? 0);
        const words = snapshot.slice(from, Math.max(end, from + stretch.answer.length));
        stretch.answer = `${snapshot.slice(from, end)} ^${idFor(words, taken)}${words.slice(end - from)}`;
        stretch.tail = snapshot.slice(from + words.length, stretch.to);
      }
      const question = sections[i]?.question ?? '';
      const heading = `## ${choice.headings?.[i]?.replace(/\s+/g, ' ').trim() || question}`;
      const ids = idsIn(stretch.answer);
      for (const id of ids) moved.set(id, link);
      // As if every thread were back: one that is out now can come back before this one does.
      const callout = home(stretch.callout, rewriteBodyLinks);
      const from = parseAsks(callout)[0]?.sourceRef ?? '';
      const source = parseRef(from);
      const out: OutAsk = { n: 0, ask: callout, before: null, after: null };
      if (source && !note.isHere(source.path)) out.from = `[[${from}]]`;
      if (heading !== `## ${question}`) out.heading = heading;
      if (stretch.lead !== eol) out.lead = stretch.lead;
      if (stretch.tail !== eol + eol) out.tail = stretch.tail;
      if (!stretch.answer) out.open = true;
      if (ids.length) out.ids = ids;
      if (stretch.answer) out.sums = paragraphsIn(stretch.answer).map((p) => p.sum);
      const heads = headingsIn(stretch.answer).map((h) => h.sum);
      if (heads.length) out.heads = heads;
      if (takesIn(snapshot.slice(yaml.length, stretch.from)) || outAt(stretch.from).at(-1)?.tightBelow) out.tightAbove = true;
      if (takesIn(stretch.answer + stretch.tail) && (snapshot[stretch.to] === '>' || outAt(stretch.to)[0]?.tightAbove)) out.tightBelow = true;
      return { out, stretch, section: `${heading}${eol}${eol}${stretch.answer}${eol}` };
    });
    asks.forEach(({ section }, i) => {
      const next = asks[i + 1]?.section;
      if (next && headingsIn(section + eol + next).every((h) => h.at !== section.length + eol.length)) throw new Refused(UNCLOSED(sections[i]?.question ?? ''));
    });
    const answers = answersNow.filter((entry) => choice.thread.asks.some((ask) => ask.sourceRef && sameRef(entry, ask.sourceRef)));
    return { title, name, folder: choice.folder, path, link, asks, answers };
  });
  if (new Set(drafts.map((d) => d.path)).size < drafts.length) throw new Refused(SAME_TITLE);

  // The callouts are kept as they are, so how a link in one was written needs no note.
  const leaving = drafts.flatMap((d) => d.asks).sort((a, b) => a.stretch.from - b.stretch.from);
  let own = withProperty(yaml, RECORD, undefined);
  let from = yaml.length;
  for (const { stretch } of leaving) {
    own += snapshot.slice(from, stretch.from);
    from = stretch.from + stretch.callout.length;
  }
  own += snapshot.slice(from);
  const seen = [...linksTo(own, '', new Set(moved.keys()), note.isHere), ...elsewhere(new Set(moved.keys()))];

  const follow = (text: string): string => retarget(text, note.isHere, moved);
  const pieces = drafts.map((d): Planned => {
    let text = retarget(d.asks.map((a) => a.section).join(eol), note.isHere, moved, rewriteBodyLinks);
    const properties: [string, string[] | string][] = [['title', d.title]];
    if (note.date) properties.push(['date', note.date]);
    if (d.answers.length) properties.push([ANSWERS, d.answers.map(follow)]);
    for (const [key, value] of properties) text = withProperty(text, key, value);
    const out: OutPiece = { piece: `[[${d.link}]]`, title: d.title, answers: d.answers, asks: d.asks.map((a) => a.out) };
    const spelled = spelledOf(seen, idsOf(out), note.link);
    if (spelled) out.spelled = spelled;
    return { name: d.name, folder: d.folder, path: d.path, text, out };
  });

  // The body without the threads, and where every Ask that is out would stand in it.
  const top = yaml.length;
  let left = '';
  let at = 0;
  const order: { ask: OutAsk; at: number }[] = [];
  const keep = (to: number): void => {
    while (before[0] && before[0].at <= to) {
      const [next] = before.splice(0, 1);
      if (!next) break;
      left += retarget(body.slice(at, next.at), note.isHere, moved, rewriteBodyLinks);
      at = Math.max(at, next.at);
      order.push({ ask: next.ask, at: left.length });
    }
    left += retarget(body.slice(at, to), note.isHere, moved, rewriteBodyLinks);
    at = to;
  };
  for (const { out, stretch } of leaving) {
    keep(stretch.from - top);
    order.push({ ask: out, at: left.length });
    at = stretch.to - top;
  }
  keep(body.length);

  const marks = anchored(left, order);
  const marked = (p: OutPiece): OutPiece => ({ ...p, asks: p.asks.map((a) => marks.get(a) ?? a) });
  const whole = wholeYaml(yaml, record, (p) => p.answers, home);
  // A Piece that these words go to again is not one whose words are back.
  const done = (record?.done ?? []).filter((d) => !pieces.some((p) => pathIn(p.out.piece) === pathIn(d.piece)));
  const now: GraduationRecord = {
    note: note.link,
    was: whole || null,
    ...(isCrlf(snapshot) ? { crlf: true as const } : {}),
    pieces: [...earlier, ...pieces.map((p) => p.out)].map(marked),
    ...(done.length ? { done } : {}),
  };
  const every = movedBy(now.pieces);
  const properties = withProperty(yamlWithout(whole, now.pieces, (text) => retarget(text, note.isHere, every)), RECORD, now);
  return { pieces, sitting: (whole ? properties : inEol(properties, eol)) + left, moved };
}

/** Pure: a text with the links to these Pieces' blocks named as the blocks of the Sitting again. */
export function backFrom(pieces: OutPiece[], link: string): (text: string, rewrite?: typeof rewriteLinks) => string {
  const moved = movedBy(pieces);
  return (text, rewrite = rewriteLinks) => rewrite(text, ({ path, sub }) => {
    const id = /^#\^/.test(sub) ? blockOf(sub) : null;
    if (!id || moved.get(id) !== path.trim()) return null;
    const spelled = pieces.find((p) => idsOf(p).includes(id))?.spelled?.[id];
    return { path: typeof spelled === 'string' ? spelled : link, sub };
  });
}

/**
 * Graduate one or more threads of a Sitting, read as `snapshot`. Throws a
 * Refusal, having written nothing, when a title is missing or taken, or when
 * the Sitting no longer reads as `snapshot`. When a write fails after the first
 * Piece is made, the Refusal says what there is and how to go on. `fillsEmpty`:
 * an empty note at the path of a Piece is one that a stop left before its first
 * word was in it.
 */
export async function graduate(app: App, sitting: TFile, snapshot: string, choices: PieceChoice[], { fillsEmpty = false } = {}): Promise<Graduated> {
  const isSittingFrom = (source: string) => (path: string) => app.metadataCache.getFirstLinkpathDest(path, source)?.path === sitting.path;
  const texts = await linkingTexts(app, sitting, choices, snapshot, isSittingFrom);
  const idLines = await idLinesOf(app, sitting, snapshot, choices);
  const note: SittingNote = { link: refOf(sitting).path, date: sittingName(sitting.basename).date, isHere: isSittingFrom(sitting.path) };
  const elsewhere = (ids: Set<string>): Seen[] => texts.flatMap(({ file, text }) => linksTo(text, refOf(file).path, ids, isSittingFrom(file.path)));
  const plan = planGraduation(snapshot, choices, note, elsewhere, idLines);

  // A Piece that is there already, word for word, is what a graduation that was stopped left behind.
  const there = new Map<Planned, TFile>();
  const empty = new Map<Planned, TFile>();
  for (const p of plan.pieces) {
    const file = app.vault.getFileByPath(p.path);
    if (!file) continue;
    const text = await app.vault.read(file);
    if (text === '' && fillsEmpty) {
      empty.set(p, file);
      continue;
    }
    if (text !== p.text) throw new Refused(text && p.text.startsWith(text) ? unfinished(p.name, p.folder) : taken(p.name, p.folder));
    there.set(p, file);
  }
  if (await app.vault.read(sitting) !== snapshot) throw new Refused(CHANGED);

  const made: TFile[] = [];
  for (const p of plan.pieces) {
    try {
      const blank = empty.get(p);
      if (blank) await app.vault.process(blank, (is) => is || p.text);
      const file = there.get(p) ?? blank ?? await app.vault.create(p.path, p.text);
      if (await app.vault.read(file) !== p.text) throw new Error('what is on disk is not what was written');
      made.push(file);
    } catch (e) {
      const left = await onDisk(app, p.path);
      const why = left === null || p.text.startsWith(left) ? notMade(p.name, e instanceof Error ? e.message : String(e), left !== null) : taken(p.name, p.folder);
      throw new Refused(made.length ? halfway(made.map((f) => f.basename), why) : why);
    }
  }
  try {
    await giveUp(app, sitting, snapshot, choices, idLines, plan, made, (text, again, lines) => planGraduation(text, again, note, elsewhere, lines));
  } catch (e) {
    throw new Refused(halfway(made.map((f) => f.basename), notSaved(sitting, e).message));
  }

  const unlinked: string[] = [];
  for (const { file } of texts) {
    const change = (text: string): string => retarget(text, isSittingFrom(file.path), plan.moved);
    if (!(await relinked(app, file, change))) unlinked.push(file.basename);
  }
  return { pieces: made, canGoBack: made.filter((_, i) => idsOf(plan.pieces[i]?.out ?? { asks: [] }).length > 0), unlinked };
}

/** Longer than another program takes to write a note: what reads the same before and after is no half of one. */
const STILL_MS = 150;

/** The text of a note that nobody is writing at this moment, or null. */
async function stillText(app: App, file: TFile): Promise<string | null> {
  const before = await app.vault.read(file);
  await new Promise((resolve) => { window.setTimeout(resolve, STILL_MS); });
  return await app.vault.read(file) === before ? before : null;
}

/**
 * Pure: the same threads in a text that another program has written in since `was` was read, with their id lines. Null
 * unless each question stands there with all that was under it. Lines that came below an answer are a part of it, as
 * they would be had they come before the press.
 */
export function carriedChoices(was: string, now: string, choices: PieceChoice[], idLines: Map<Ask, number>): { choices: PieceChoice[]; idLines: Map<Ask, number> } | null {
  const plain = (text: string): string => text.replace(/\r\n/g, '\n');
  const [before, after] = [wholeAsks(was), wholeAsks(now)];
  const lines = new Map<Ask, number>();
  const carried = (ask: Ask): Ask | null => {
    // Asked twice in one note: told apart by their order, when there are as many as there were.
    const [old, same] = [sameAsks(before, ask), sameAsks(after, ask)];
    const to = same[old.findIndex((a) => a.callout.start === ask.callout.start)];
    if (!to || same.length !== old.length) return null;
    const [a, b] = [stretchOf(was, ask), stretchOf(now, to)];
    const has = plain(b.answer);
    const had = plain(a.answer);
    if (plain(a.callout) !== plain(b.callout) || !(has === had || (had && has.startsWith(`${had}\n`)))) return null;
    const idLine = idLines.get(ask);
    if (idLine !== undefined) lines.set(to, idLine + to.callout.start - ask.callout.start);
    return to;
  };
  const out: PieceChoice[] = [];
  for (const choice of choices) {
    const asks = choice.thread.asks.map(carried);
    if (!asks.every((a) => a !== null)) return null;
    out.push({ ...choice, thread: { ...choice.thread, asks } });
  }
  return { choices: out, idLines: lines };
}

/**
 * The Sitting gives up the words that the Pieces hold by now. When another program wrote in it since it was read, what
 * leaves is looked for again in the text as it is: stopping there left the words in both notes (13 of 200 with a sync in
 * the same moment, 2026-12-24).
 */
async function giveUp(app: App, sitting: TFile, snapshot: string, choices: PieceChoice[], idLines: Map<Ask, number>, first: GraduationPlan, made: TFile[], planFor: (text: string, choices: PieceChoice[], idLines: Map<Ask, number>) => GraduationPlan): Promise<void> {
  let plan = first;
  let text = snapshot;
  const hasLeft = (now: string): boolean => {
    const out = recordIn(readProperties(now)[RECORD])?.pieces.map((p) => pathIn(p.piece)) ?? [];
    return plan.pieces.every((p) => out.includes(pathIn(p.out.piece)));
  };
  for (let i = 0; i < TRIES; i++) {
    if (i > 0) {
      const now = await stillText(app, sitting);
      if (now === null) continue;
      if (hasLeft(now)) {
        // An editor that still has the words would save them again.
        if (await standsNow(app, sitting, hasLeft)) return;
        continue;
      }
      const again = carriedChoices(snapshot, now, choices, idLines);
      if (!again) break;
      const next = planFor(now, again.choices, again.idLines);
      for (const [n, piece] of next.pieces.entries()) {
        const [file, had] = [made[n], plan.pieces[n]?.text];
        if (!file || piece.text === had) continue;
        await app.vault.process(file, (is) => {
          if (is !== had) throw new Refused(MOVED(sitting.basename));
          return piece.text;
        });
      }
      [plan, text] = [next, now];
    }
    // Another press can have taken this graduation back since: what no Piece holds must not leave.
    for (const { path, text: held } of plan.pieces) if (await onDisk(app, path) !== held) throw new Refused(MOVED(sitting.basename));
    let isSame = true;
    const wrote = await writeNote(app, sitting, (is) => {
      isSame = is === text;
      return isSame ? plan.sitting : is;
    }, WHOLE);
    if (wrote && isSame && await staysWritten(app, sitting, hasLeft)) return;
  }
  throw new Refused(MOVED(sitting.basename));
}

/**
 * The answers that get an id. Not one whose source this note answers already,
 * by another Ask with the same source: with an id it would read as finished
 * (asks.ts#keptId) once it is back, and nobody finished it.
 */
async function idLinesOf(app: App, sitting: TFile, snapshot: string, choices: PieceChoice[]): Promise<Map<Ask, number>> {
  const answered = listOf(readProperties(snapshot)[ANSWERS]).map(String);
  const lines = snapshot.split('\n');
  const out = new Map<Ask, number>();
  for (const ask of choices.flatMap((c) => c.thread.asks)) {
    if (idsIn(lines.slice(ask.answer.start, ask.answer.end).join('\n')).length || answered.some((a) => sameRef(a, ask.sourceRef))) continue;
    const line = await answerIdLine(app, sitting, ask);
    if (line !== null) out.set(ask, line);
  }
  return out;
}

/** What is at a path, whether or not Obsidian knows of it yet. */
async function onDisk(app: App, path: string): Promise<string | null> {
  const { adapter } = app.vault;
  return await adapter.exists(path) ? adapter.read(path) : null;
}

const TRIES = 5;

/** Change the links in one note. False when it could not be saved, whatever the reason: the others are still to do. */
export async function relinked(app: App, file: TFile, change: (text: string) => string): Promise<boolean> {
  try {
    for (let i = 0; i < TRIES; i++) if (await writeNote(app, file, change, WHOLE)) return true;
  } catch (e) {
    console.error('[keep-writing]', e);
  }
  return false;
}

/**
 * After a stop: point every link that still names the Sitting for these blocks at the Piece that has them. Each note is
 * read, because the index can be older than what was written since. Returns the notes that were changed, those that could
 * not be saved, and those with a link to a block in `lost`, which is in no Piece.
 */
export async function followLinks(app: App, sitting: TFile, moved: Map<string, string>, lost: Set<string>): Promise<Record<'followed' | 'unsaved' | 'dead', string[]>> {
  const out: Record<'followed' | 'unsaved' | 'dead', string[]> = { followed: [], unsaved: [], dead: [] };
  const ids = new Set([...moved.keys(), ...lost]);
  if (ids.size === 0) return out;
  for (const file of app.vault.getMarkdownFiles()) {
    if (file.path === sitting.path) continue;
    const isSitting = (path: string): boolean => app.metadataCache.getFirstLinkpathDest(path, file.path)?.path === sitting.path;
    const found = new Set<string>();
    // Words about a link, in code or in a comment, are not one.
    const follow = (text: string): string => rewriteLinks(text, ({ path, sub, markdown, code, hidden }) => {
      const id = /^#\^/.test(sub) ? blockOf(sub) : null;
      if (!id || !ids.has(id) || !path || markdown || code || hidden || !isSitting(path.trim())) return null;
      found.add(id);
      const to = moved.get(id);
      return to ? { path: to, sub } : null;
    });
    // Gone in this moment: then it has no link.
    const text = await app.vault.cachedRead(file).catch(() => '');
    if (![...ids].some((id) => text.includes(`#^${id}`))) continue;
    const isBehind = follow(text) !== text;
    if ([...found].some((id) => lost.has(id))) out.dead.push(file.basename);
    if (isBehind) out[await relinked(app, file, follow) ? 'followed' : 'unsaved'].push(file.basename);
  }
  return out;
}

/** Every link Obsidian's index has for a note, and whether the note holds a record: the index does not see the links in a callout there. */
export function linksIn(app: App, file: TFile): { links: string[]; record: boolean } {
  const cache = app.metadataCache.getFileCache(file);
  const refs = [...(cache?.links ?? []), ...(cache?.embeds ?? []), ...(cache?.frontmatterLinks ?? [])];
  return { links: refs.map((r) => r.link), record: cache?.frontmatter?.[RECORD] !== undefined };
}

/** The other notes that link to an answer in these threads, as they are on disk. */
async function linkingTexts(app: App, sitting: TFile, choices: PieceChoice[], snapshot: string, isSittingFrom: (source: string) => (path: string) => boolean): Promise<{ file: TFile; text: string }[]> {
  const lines = snapshot.split('\n');
  const ids = new Set(choices.flatMap((c) => c.thread.asks.flatMap((a) => idsIn(lines.slice(a.answer.start, a.answer.end).join('\n')))));
  const out: { file: TFile; text: string }[] = [];
  for (const file of app.vault.getMarkdownFiles()) {
    if (file.path === sitting.path) continue;
    const { links, record } = linksIn(app, file);
    const namesSitting = isSittingFrom(file.path);
    const named = links.some((link) => {
      const [path = '', sub = ''] = link.split('#');
      return sub.startsWith('^') && ids.has(sub.slice(1)) && namesSitting(path);
    });
    if (!named && !record) continue;
    const text = await app.vault.read(file);
    if (named || linksTo(text, '', ids, namesSitting).length) out.push({ file, text });
  }
  return out;
}
