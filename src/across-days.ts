// A thread across days: a question each time it was asked, and every question that grew from its answers, on whichever day.
// See docs/guide.md, "Read a thread across days".
//
// The Thread of one note (threads.ts) is its part of one day, and the rule is the same: the `from` line says it, and nothing
// is judged. A question names one place, and an answer holds places: so each question has one way up, all of them end at one
// root, and from any of them the same thread is found. What only reads alike is not in it.
//
// Obsidian's index says which notes name a place; those notes are read, and nothing else is, and nothing is kept. It works
// on notes that are gone too: two questions that name the same lost paragraph still name the same one.

import type { App, TFile } from 'obsidian';
import { headingLines, sameAsks, standingAsks } from './asks';
import type { AskState } from './asks';
import { underHeading } from './answers-before';
import { withoutIds } from './blocks';
import { questionAt, questionsInText } from './bank';
import { dayIn, isCopyName, isTemplate, namedDayIn } from './daily';
import { RECORD, lineStarts, partsOf, pathIn, recordIn } from './graduation-record';
import type { OutAsk, OutPiece } from './graduation-record';
import { closingKeys } from './left-open';
import { answeredKeys } from './links';
import { markdownLines } from './markdown-lines';
import { openNotes, textNow } from './note-write';
import { placeOfQuestion } from './own-questions';
import { shownOf } from './own-words';
import type { Shown } from './own-words';
import { sectionsIn } from './piece-sections';
import { isNotOwn } from './read-again';
import { blocksOf, parseRef, paragraphTexts, resolveRef, stripBlockDecoration, virtualId } from './refs';
import type { BlockText, Ref } from './refs';
import { isSitting } from './target';

export interface Folders {
  sittingsFolder: string;
  bankFolder: string;
}

/** Where the owner is: a line of a note, as its editor has it. */
export interface Standing {
  file: TFile;
  document: string;
  line: number;
}

/** One answer in a thread, or a question that waits for one. */
export interface ThreadEntry {
  /** The note with the words: the daily note, or the piece they left with. Null when it is gone. */
  file: TFile | null;
  name: string;
  /** 2026-03-01, or empty when nothing says it. */
  day: string;
  /** The note says no day. This is that of the file, which a sync can change. */
  isFileDay: boolean;
  question: string;
  state: AskState;
  /** The day an open question comes back on. */
  due: string | null;
  shown: Shown[];
  /** The day of the answer that it grew from. */
  grewFrom: string | null;
  /** The owner came from this one. */
  isHere: boolean;
  /** The words are a copy, folded in a later question. The answer itself is gone. */
  isCopy: boolean;
  /** The words left with a piece, and cannot be told from others there. */
  isLost: boolean;
  /** Its question in the note, to find the line again. */
  sourceRef: string;
  nth: number;
  /** What it asks about, as a link from anywhere, and the words that were pasted with it in `daily`. */
  about: { ref: Ref; key: string | null; pasted: string; daily: TFile };
}

export interface AcrossDays {
  /** The question at the root, as it is asked now. */
  title: string;
  /** What it was asked about, when that is the owner's own words. */
  beginning: { shown: Shown[]; name: string; file: TFile | null; isGone: boolean; isHidden: boolean } | null;
  /** From the first day to the last. */
  entries: ThreadEntry[];
  /** Answers in notes that Obsidian leaves out of its search, or that are of somebody else. */
  leftOut: number;
  /** Notes that Obsidian had not read when the page gave up waiting for it. Nothing is known of them. */
  unread: number;
}

/** Told while Obsidian still reads the notes: how many it has, and how many there are. */
export type Waits = (read: number, of: number) => void;

/** A place: `path.md#^id`, the id in small letters, as Obsidian has it. One whose note is gone begins with a question mark, and one that names no paragraph has the question's words in it. */
type Place = string;

interface Node {
  entry: Omit<ThreadEntry, 'about'>;
  source: Place;
  /** The same as the callout has it. */
  ref: Ref;
  holds: Place[];
  pasted: string;
  /** The note that the callout is in, and the lines of the question in the note where its words are now. */
  daily: TFile;
  from: number;
  to: number;
  isOut: boolean;
  /** What it answered before, as it was copied. */
  copies: { ref: Ref; name: string; words: string }[];
}

/** No work goes on longer than this without a break for whoever is typing. */
const SLICE_MS = 8;
const ID_AT_END = /(?:^|\s)\^([A-Za-z0-9-]+)\s*$/;
const COPY = /^>\s*>\s*\[!quote\]-\s+What you wrote in \[\[([^\]|]+)(?:\|([^\]]*))?\]\]\s*$/;
const ONLY_LINKS = /^>\s*>\s*Only the links are here\./;

/** How often the index is looked at while Obsidian reads the notes, and how long without a step forward. */
const INDEX_MS = 150;
const NO_STEP_MS = 10_000;

const small = (id: string): string => id.toLowerCase();
/** The id of some words, as refs.ts makes it for a paragraph. */
const idOfWords = (words: string): string => virtualId(stripBlockDecoration(words));

/** Pure: the ids that stand in these lines. One in a block of code names nothing. */
const writtenIn = (lines: string[]): string[] =>
  markdownLines(lines.join('\n')).flatMap(({ line, verbatim }) => (verbatim ? [] : ID_AT_END.exec(line)?.[1] ?? [])).map(small);

/**
 * Pure: the ids by which a link can name something in the lines `from` up to `to`. `sure` are those that Obsidian and
 * refs.ts give its blocks. The others name it when nothing else has the id: one that is not indexed yet, the one that a
 * paragraph had before an id was written to it, and that of the first words, by which an answer without ids is quoted.
 */
function idsIn(lines: string[], from: number, to: number, blocks: BlockText[]): { sure: string[]; others: string[] } {
  const here = lines.slice(from, to);
  const own = blocks.filter((b) => b.line >= from && b.line < to);
  const [first = ''] = here.join('\n').trim().split(/\n[ \t]*\n/);
  return { sure: own.map((b) => small(b.id)), others: [...writtenIn(here), ...own.map((b) => virtualId(b.text)), ...(first ? [idOfWords(first)] : [])] };
}

/** Pure: the same of a copy, which no index has: its paragraphs, and the items of its lists. */
function idsInCopy(words: string): string[] {
  const out = new Set(writtenIn(words.split('\n')));
  let block: string[] = [];
  const end = (): void => {
    if (block.length) out.add(idOfWords(block.join('\n')));
    block = [];
  };
  for (const run of words.split(/\n[ \t]*\n/)) if (run.trim()) out.add(idOfWords(run));
  for (const { line, verbatim, level } of markdownLines(words)) {
    if (!line.trim() || verbatim || level || /^\s*(?:[-*+]|\d+[.)])\s/.test(line)) end();
    if (line.trim() && !verbatim) block.push(line);
    if (level) end();
  }
  end();
  return [...out];
}

/** Pure: the blocks of the saved note in the text that its editor has now. One that is being changed has no words yet that a link could name. */
function blocksNow(blocks: BlockText[], saved: string[], now: string[]): BlockText[] {
  const most = Math.min(saved.length, now.length);
  let head = 0;
  while (head < most && saved[head] === now[head]) head++;
  if (head === saved.length && head === now.length) return blocks;
  let tail = 0;
  while (tail < most - head && saved.at(-1 - tail) === now.at(-1 - tail)) tail++;
  const by = now.length - saved.length;
  return blocks.flatMap((b) => (b.last < head ? [b] : b.line >= saved.length - tail ? [{ ...b, line: b.line + by, last: b.last + by }] : []));
}

/** Its source. A link can name the heading above the paragraph too: `note#Heading#^id`. */
const sourceOf = (link: string): Ref | null => parseRef(link.replace(/#[^^|\]][^|\]]*(?=#\^)/, ''));

/** Pure: the answers from before that are folded in a callout, each with its words. */
function copiesIn(callout: string[]): Node['copies'] {
  const out: Node['copies'] = [];
  callout.forEach((line, i) => {
    const [, link = '', name = ''] = COPY.exec(line) ?? [];
    const ref = parseRef(link);
    if (!ref || ONLY_LINKS.test(callout[i + 1] ?? '')) return;
    const rest = callout.slice(i + 1);
    const to = rest.findIndex((l) => !/^>\s*>/.test(l) || COPY.test(l));
    out.push({ ref, name: name || ref.path, words: rest.slice(0, to < 0 ? undefined : to).map((l) => l.replace(/^>\s*>\s?/, '')).join('\n') });
  });
  return out;
}

/** What has been read of the vault, for one thread. */
class Reading {
  private readonly naming = new Map<string, Set<TFile>>();
  private readonly records = new Map<string, { daily: TFile; piece: OutPiece }[]>();
  /** Where a paragraph went with a piece. */
  private readonly moved = new Map<Place, Place>();
  private readonly texts = new Map<string, Promise<void>>();
  private readonly bySource = new Map<Place, Node[]>();
  private readonly byHeld = new Map<Place, Node[]>();
  /** The questions that have a copy of an answer, by the place of that answer. */
  private readonly byCopied = new Map<Place, Node[]>();
  private readonly nodes: Node[] = [];
  private readonly dayOf: (file: TFile) => string;
  private readonly namedDay: (file: TFile) => string | null;
  private closing = new Set<Place>();
  private since = performance.now();
  /** Notes that Obsidian has not read. */
  unread = 0;

  constructor(private readonly app: App, private readonly folders: Folders, private readonly here: Standing, private readonly isOver: () => boolean, private readonly waits: Waits) {
    this.dayOf = dayIn(app, folders.sittingsFolder);
    this.namedDay = namedDayIn(app, folders.sittingsFolder);
  }

  async breathe(): Promise<void> {
    if (performance.now() - this.since > SLICE_MS) {
      await new Promise((resolve) => { window.setTimeout(resolve, 0); });
      this.since = performance.now();
    }
    if (this.isOver()) throw new Over();
  }

  /**
   * After a first start Obsidian reads the notes for a minute or more. Until it has read a note, nobody can say which
   * questions name it, whether it was clipped, or where its words went. So the page waits, as the list of one's own old
   * questions does, and goes on without the rest when nothing happens any more.
   */
  private async indexed(): Promise<void> {
    const { vault, metadataCache } = this.app;
    let [least, until] = [Infinity, 0];
    for (;;) {
      const files = vault.getMarkdownFiles();
      this.unread = files.filter((f) => !metadataCache.getFileCache(f)).length;
      if (this.unread === 0) return;
      if (this.unread < least) [least, until] = [this.unread, performance.now() + NO_STEP_MS];
      else if (performance.now() > until) return;
      this.waits(files.length - this.unread, files.length);
      await new Promise((resolve) => { window.setTimeout(resolve, INDEX_MS); });
      await this.breathe();
    }
  }

  /** Of somebody else, or left out of the search. Whoever stands in the note reads it. */
  isOthers(file: TFile): boolean {
    return file.path !== this.here.file.path && isNotOwn(this.app, file);
  }

  /** The text of a note as it is now, and its blocks there. */
  async textOf(file: TFile): Promise<{ text: string; lines: string[]; blocks: BlockText[] }> {
    // Gone in this moment: then it says nothing.
    const text = (file.path === this.here.file.path ? this.here.document : await textNow(this.app, file).catch(() => '')).replace(/\r/g, '');
    const saved = (await this.app.vault.cachedRead(file).catch(() => '')).replace(/\r/g, '');
    const cache = this.app.metadataCache.getFileCache(file);
    const lines = text.split('\n');
    return { text, lines, blocks: cache ? blocksNow(blocksOf(cache, saved), saved.split('\n'), lines) : [] };
  }

  /** One look at the index: which notes name which paragraph. */
  async begin(): Promise<void> {
    const { metadataCache, vault } = this.app;
    await this.indexed();
    this.closing = await closingKeys(this.app, this.folders.bankFolder);
    const open = openNotes(this.app);
    // Notes that are open can say more than the index has.
    const ahead: TFile[] = [];
    for (const file of vault.getMarkdownFiles()) {
      await this.breathe();
      const cache = metadataCache.getFileCache(file);
      if (!cache) continue;
      if (open.has(file.path) || file.path === this.here.file.path) ahead.push(file);
      for (const { link } of [...(cache.links ?? []), ...(cache.frontmatterLinks ?? [])]) this.addNaming(link, file);
      for (const piece of recordIn(cache.frontmatter?.[RECORD])?.pieces ?? []) {
        const at = metadataCache.getFirstLinkpathDest(pathIn(piece.piece), file.path);
        for (const id of piece.asks.flatMap((a) => a.ids ?? [])) {
          this.addNaming(`#^${id}`, file);
          if (at) this.moved.set(`${file.path}#^${small(id)}`, `${at.path}#^${small(id)}`);
        }
        if (at) this.records.set(at.path, [...(this.records.get(at.path) ?? []), { daily: file, piece }]);
      }
    }
    for (const file of ahead) await this.read(file);
  }

  private addNaming(link: string, file: TFile): void {
    const at = link.indexOf('#^');
    const name = at < 0 ? this.nameIn(link) : small(link.slice(at + 2));
    const known = this.naming.get(name);
    if (known) known.add(file);
    else this.naming.set(name, new Set([file]));
  }

  /** The last part of a path, for links that name a note only. */
  private readonly nameIn = (path: string): string => `/${path.replace(/#.*$|\.md$/g, '').split('/').at(-1)?.toLowerCase() ?? ''}`;

  /** The one place that a `from` line names. */
  placeOf(ref: Ref, from: TFile, question: string): Place {
    const at = resolveRef(this.app, ref, from.path);
    const place = `${at?.file.path ?? `?${ref.path}`}${ref.blockId ? `#^${small(ref.blockId)}` : `|${question}`}`;
    return this.moved.get(place) ?? place;
  }

  /** Read a note once: its questions, with where they come from and what stands under them. */
  read(file: TFile): Promise<void> {
    const known = this.texts.get(file.path);
    if (known) return known;
    const reading = this.readNow(file);
    this.texts.set(file.path, reading);
    return reading;
  }

  private async readNow(file: TFile): Promise<void> {
    if (file.path.startsWith(`${this.folders.bankFolder}/`) || isTemplate(this.app, file.path)) return;
    await this.breathe();
    // Whether it is somebody else's is not known.
    if (file.path !== this.here.file.path && !this.app.metadataCache.getFileCache(file)) return;
    const { text, lines, blocks } = await this.textOf(file);
    const isOut = this.isOthers(file);
    this.readQuestions(file, text, blocks, isOut);
    for (const { daily } of this.records.get(file.path) ?? []) {
      // One that is being read already waits for this one: a piece can have been merged back into its own daily note.
      if (!this.texts.has(daily.path)) await this.read(daily);
    }
    await this.readPieces(file, isOut);
    this.readOldPiece(file, text, lines, blocks, isOut);
  }

  private dayIn(file: TFile): Pick<ThreadEntry, 'day' | 'isFileDay'> {
    const inName = /\d{4}-\d{2}-\d{2}/.exec(file.basename)?.[0];
    const named = isSitting(file, this.folders.sittingsFolder) ? this.namedDay(file) : inName;
    const said: unknown = this.app.metadataCache.getFileCache(file)?.frontmatter?.['date'];
    const day = named ?? (typeof said === 'string' ? /^\d{4}-\d{2}-\d{2}/.exec(said)?.[0] : undefined);
    return day ? { day, isFileDay: false } : { day: this.dayOf(file), isFileDay: true };
  }

  private nameOf(file: TFile, day: string): string {
    // A daily note in folders of years and months has a name that says nothing: 05.
    return /\d{4}|\D{4}/.test(file.basename) ? file.basename : day;
  }

  private add(node: Node): void {
    this.nodes.push(node);
    this.bySource.set(node.source, [...(this.bySource.get(node.source) ?? []), node]);
    for (const { ref } of node.copies) {
      const place = this.placeOf(ref, node.daily, node.entry.question);
      this.byCopied.set(place, [...(this.byCopied.get(place) ?? []), node]);
    }
    for (const place of node.holds) this.byHeld.set(place, [...(this.byHeld.get(place) ?? []), node]);
  }

  private readQuestions(file: TFile, text: string, blocks: BlockText[], isOut: boolean): void {
    const lines = text.split('\n');
    const asks = standingAsks(text);
    const day = this.dayIn(file);
    const holder = new Map<string, number>();
    const ids = asks.map((a) => idsIn(lines, a.answer.start, a.answer.end, blocks));
    // An id that stands twice is that of the last, as in the Thread of one note.
    ids.forEach(({ others }, i) => { for (const id of others) holder.set(id, i); });
    ids.forEach(({ sure }, i) => { for (const id of sure) holder.set(id, i); });
    asks.forEach((ask, i) => {
      const ref = sourceOf(ask.sourceRef);
      const under = shownOf(lines.slice(ask.answer.start, ask.answer.end).join('\n'));
      if (!ref) return;
      this.add({
        entry: {
          file, name: this.nameOf(file, day.day), ...day, question: ask.question, state: ask.state, due: ask.state === 'open' ? ask.due ?? null : null,
          shown: under.length ? under : shownOf(ask.typed), grewFrom: null, isHere: false, isCopy: false, isLost: false,
          sourceRef: ask.sourceRef, nth: sameAsks(asks, ask).indexOf(ask),
        },
        source: this.placeOf(ref, file, ask.question), ref,
        holds: [...holder].flatMap(([id, at]) => (at === i ? [`${file.path}#^${id}`] : [])),
        pasted: ask.pasted, daily: file, from: ask.callout.start, to: ask.answer.end, isOut,
        copies: ask.again ? copiesIn(lines.slice(ask.callout.start, ask.callout.end + 1)) : [],
      });
    });
  }

  /** The questions of a daily note whose words left with a piece: the record says which, and the piece has the words as they are now. */
  private async readPieces(daily: TFile, isOut: boolean): Promise<void> {
    const { metadataCache } = this.app;
    const record = recordIn(metadataCache.getFileCache(daily)?.frontmatter?.[RECORD]);
    const day = this.dayIn(daily);
    for (const piece of record?.pieces ?? []) {
      const at = metadataCache.getFirstLinkpathDest(pathIn(piece.piece), daily.path);
      const { text, lines, blocks } = at ? await this.textOf(at) : { text: '', lines: [], blocks: [] };
      const { body } = partsOf(text);
      const top = text.length - body.length;
      // Of two notes with the same record, one is a copy of a sync, and says nothing more.
      const all = (at && this.records.get(at.path)) ?? [];
      const others = all.filter((r) => r.daily !== daily && !isCopyName(r.daily.basename)).map((r) => r.piece.asks);
      const { known } = sectionsIn(body, [piece.asks, ...others]);
      const starts = lineStarts(text);
      const lineOf = (offset: number): number => Math.max(starts.findLastIndex((s) => s <= offset), 0);
      for (const out of piece.asks) {
        const section = known.get(out);
        const [from, to] = section ? [lineOf(top + section.at), lineOf(top + section.to - 1) + 1] : [-1, -1];
        const ids = section ? idsIn(lines, from, to, blocks) : { sure: [], others: [] };
        this.addOut(out, { daily, at, day, isOut: at?.path !== this.here.file.path && (isOut || (!!at && this.isOthers(at))) }, { words: section?.words ?? null, from, to, ids: [...ids.sure, ...ids.others] });
      }
    }
  }

  private addOut(out: OutAsk, { daily, at, day, isOut }: { daily: TFile; at: TFile | null; day: Pick<ThreadEntry, 'day' | 'isFileDay'>; isOut: boolean }, { words, from, to, ids: found }: { words: string | null; from: number; to: number; ids: string[] }): void {
    const callout = out.ask.replace(/\r/g, '').trimEnd();
    const [ask] = standingAsks(callout);
    const ref = sourceOf(out.from ?? ask?.sourceRef ?? '');
    if (!ask || !ref) return;
    const file = at ?? daily;
    const ids = [...new Set([...(out.ids ?? []).map(small), ...found])];
    // A question about a paragraph without an id still names the daily note that it left: only written ids are changed in links.
    const left = ids.map((id) => `${daily.path}#^${id}`).filter((place) => at && !this.byHeld.has(place));
    this.add({
      entry: {
        file, name: at?.basename ?? this.nameOf(daily, day.day), ...day, question: ask.question, state: out.open ? 'open' : 'written', due: null,
        shown: words === null ? [] : shownOf(words), grewFrom: null, isHere: false, isCopy: false, isLost: words === null && !out.open, sourceRef: ask.sourceRef, nth: 0,
      },
      source: this.placeOf(ref, daily, ask.question), ref,
      holds: [...new Set([...ids.map((id) => `${file.path}#^${id}`), ...left])],
      pasted: ask.pasted, daily, from, to, isOut,
      copies: ask.again ? copiesIn(callout.split('\n')) : [],
    });
  }

  /** A piece from before there was a record says that it answers a question of a bank, and has the question as a heading. */
  private readOldPiece(file: TFile, text: string, lines: string[], blocks: BlockText[], isOut: boolean): void {
    const { basename, path } = file;
    if (this.records.has(file.path) || isSitting(file, this.folders.sittingsFolder)) return;
    const is = headingLines(lines);
    for (const key of answeredKeys(this.app, file)) {
      if (!key.startsWith(`${this.folders.bankFolder}/`)) continue;
      const question = this.wordings.get(key);
      const under = question && underHeading(text, question);
      if (!question || !under) continue;
      const from = lines.findIndex((l, i) => is[i] && l.replace(/^#+\s+/, '').trim() === question);
      const day = this.dayIn(file);
      const { sure, others } = idsIn(lines, from + 1, from + 1 + under.length, blocks);
      this.add({
        entry: {
          file, name: basename, ...day, question, state: 'written', due: null, shown: shownOf(under.join('\n')), grewFrom: null, isHere: false, isCopy: false, isLost: false,
          sourceRef: key.replace('.md#', '#'), nth: 0,
        },
        source: key, ref: parseRef(key.replace('.md#', '#')) ?? { path: key }, holds: [...new Set([...sure, ...others])].map((id) => `${path}#^${id}`),
        pasted: '', daily: file, from, to: from + 1 + under.length, isOut, copies: [],
      });
    }
  }

  /** The words of the bank questions that were met, by which an old piece is known. */
  private readonly wordings = new Map<Place, string>();

  /** The question that the line is in, or an answer to it. */
  at(file: TFile, line: number): Node | null {
    return this.nodes.find((n) => n.entry.file?.path === file.path && n.from <= line && line < n.to) ?? null;
  }

  /** Every question that stands in this note. */
  in(file: TFile): Node[] {
    return this.nodes.filter((n) => n.entry.file?.path === file.path && n.from >= 0).sort((a, b) => a.from - b.from);
  }

  /** What a place names: a line of a bank. */
  async bankLine(place: Place): Promise<{ text: string; origin?: string; file: TFile } | null> {
    const at = place.lastIndexOf('#^');
    const file = at < 0 || !place.startsWith(`${this.folders.bankFolder}/`) ? null : this.app.vault.getFileByPath(place.slice(0, at));
    if (!file) return null;
    const id = place.slice(at + 2);
    const ref = { path: file.path.replace(/\.md$/, ''), blockId: id };
    const line = (await questionAt(this.app, ref, '', this.folders.bankFolder)) ?? questionsInText(await textNow(this.app, file).catch(() => ''), file).find((q) => small(q.ref.blockId ?? '') === id);
    return line ? { text: line.text, file, ...(line.origin === undefined ? {} : { origin: line.origin }) } : null;
  }

  /** Everything that hangs together with this place or this question. */
  async gather(from: Node | Place): Promise<{ nodes: Node[]; root: Place }> {
    const found = new Set<Node>();
    const places = new Set<Place>();
    const next: Place[] = [];
    const go = (place: Place): void => {
      if (!places.has(place)) next.push(place);
      places.add(place);
    };
    const join = (node: Node): void => {
      if (found.has(node)) return;
      found.add(node);
      // It counts, and nothing in it is followed.
      if (node.isOut) return;
      // The last question of a day is asked on every day, and each answer is of its own day.
      if (!this.closing.has(node.source)) go(node.source);
      node.holds.forEach(go);
      copied.push(node);
    };
    const copied: Node[] = [];
    if (typeof from === 'string') go(from);
    else join(from);
    for (;;) {
      await this.breathe();
      const place = next.pop();
      if (place === undefined) {
        const node = copied.pop();
        if (!node) break;
        (await this.addCopies(node)).forEach(join);
        continue;
      }
      const at = place.lastIndexOf('#^');
      if (at >= 0 && place.startsWith(`${this.folders.bankFolder}/`)) {
        const text = (await this.bankLine(place))?.text;
        if (text) this.wordings.set(place, text);
      }
      const file = this.app.vault.getFileByPath(place.replace(at < 0 ? /\|[\s\S]*$/ : /#\^[^#]*$/, ''));
      if (file) await this.read(file);
      const name = at < 0 ? this.nameIn(place.replace(/\|[\s\S]*$/, '').replace(/^\?/, '')) : place.slice(at + 2);
      for (const naming of this.naming.get(name) ?? []) await this.read(naming);
      const held = this.byHeld.get(place) ?? [];
      if (!this.closing.has(place)) this.bySource.get(place)?.forEach(join);
      held.forEach(join);
      // An answer that is gone is one to the question that has the copy.
      if (held.length === 0) this.byCopied.get(place)?.forEach(join);
    }
    return { nodes: [...found], root: [...places].find((p) => !this.byHeld.has(p)) ?? '' };
  }

  /** An answer that is gone, with its note or without, lives on in the copy that a later question has of it. That holds what grew from it. */
  private async addCopies(node: Node): Promise<Node[]> {
    const out: Node[] = [];
    for (const { ref, name, words } of node.copies) {
      const place = this.placeOf(ref, node.daily, node.entry.question);
      const file = resolveRef(this.app, ref, node.daily.path)?.file;
      if (file) await this.read(file);
      // Its id can be gone while the answer is there.
      if (this.byHeld.has(place) || (file && this.bySource.get(node.source)?.some((n) => n.entry.file === file || n.daily === file))) continue;
      const day = /\d{4}-\d{2}-\d{2}/.exec(name)?.[0] ?? /\d{4}-\d{2}-\d{2}/.exec(ref.path)?.[0] ?? '';
      const shown = shownOf(words);
      // Another program gave its note a new name: the link in the copy leads nowhere, and the answer is there.
      if (!file && this.bySource.get(node.source)?.some(({ entry }) => entry.file && day && entry.day === day && JSON.stringify(entry.shown) === JSON.stringify(shown))) continue;
      const path = place.replace(/(?:#\^[^#]*|\|[\s\S]*)$/, '');
      const copy: Node = {
        entry: {
          file: null, name, day, isFileDay: false, question: node.entry.question, state: 'written', due: null, shown, grewFrom: null,
          isHere: false, isCopy: true, isLost: false, sourceRef: node.entry.sourceRef, nth: 0,
        },
        source: node.source, ref: node.ref, holds: [...new Set([place, ...idsInCopy(words).map((id) => `${path}#^${id}`)])], pasted: node.pasted, daily: node.daily, from: -1, to: -1, isOut: false, copies: [],
      };
      this.add(copy);
      out.push(copy);
    }
    return out;
  }

  holderOf(place: Place): Node | undefined {
    return this.byHeld.get(place)?.[0];
  }
}

class Over extends Error {}

/** The paragraph that a line is in, as a place that a question can name. */
async function placeAt(reading: Reading, { file, document, line }: Standing, bankFolder: string): Promise<Place[]> {
  if (file.path.startsWith(`${bankFolder}/`)) {
    const text = document.split('\n')[line] ?? '';
    return questionsInText(text, file).map((q) => `${file.path}#^${small(q.ref.blockId ?? '')}`);
  }
  const { lines, blocks } = await reading.textOf(file);
  let [from, to] = [line, line + 1];
  if (!lines[line]?.trim()) return [];
  while (from > 0 && lines[from - 1]?.trim()) from--;
  while (to < lines.length && lines[to]?.trim()) to++;
  const { sure, others } = idsIn(lines, from, to, blocks);
  // The smallest block around the line comes first: its own item of a list, before the whole list.
  const own = blocks.filter((b) => b.line <= line && line <= b.last).sort((a, b) => (a.last - a.line) - (b.last - b.line)).map((b) => small(b.id));
  return [...new Set([...own, ...sure, ...others])].map((id) => `${file.path}#^${id}`);
}

/** The questions in a note that lead to a thread, for whoever is on none of them. */
export async function questionsHere(app: App, folders: Folders, here: Standing, isOver: () => boolean = () => false, waits: Waits = () => {}): Promise<{ question: string; line: number }[]> {
  const reading = new Reading(app, folders, here, isOver, waits);
  try {
    await reading.begin();
    return reading.in(here.file).map((n) => ({ question: n.entry.question, line: n.from }));
  } catch (e) {
    if (e instanceof Over) return [];
    throw e;
  }
}

/** The thread of the question, the answer or the paragraph at a line, or null when there is none there, or it was given up. */
export async function acrossDays(app: App, folders: Folders, here: Standing, isOver: () => boolean = () => false, waits: Waits = () => {}): Promise<AcrossDays | null> {
  const reading = new Reading(app, folders, here, isOver, waits);
  try {
    await reading.begin();
    await reading.read(here.file);
    const at = reading.at(here.file, here.line);
    let got = at ? await reading.gather(at) : null;
    for (const place of at ? [] : await placeAt(reading, here, folders.bankFolder)) {
      got = await reading.gather(place);
      if (got.nodes.length) break;
    }
    return got?.nodes.length ? await told(app, reading, got, at) : null;
  } catch (e) {
    if (e instanceof Over) return null;
    throw e;
  }
}

/** The link that names its source, with the id as it is written, and the key when that note is there. */
function namedBy({ source, ref: { blockId } }: Node): { ref: Ref; key: string | null } {
  const at = source.lastIndexOf('#^');
  const path = (at < 0 ? source.replace(/\|[\s\S]*$/, '') : source.slice(0, at)).replace(/^\?/, '').replace(/\.md$/, '');
  return { ref: blockId ? { path, blockId } : { path }, key: source.startsWith('?') ? null : blockId ? `${path}.md#^${blockId}` : `${path}.md` };
}

/** What is said of them, in the order of the days. */
async function told(app: App, reading: Reading, { nodes, root }: { nodes: Node[]; root: Place }, at: Node | null): Promise<AcrossDays | null> {
  const own = nodes.filter((n) => !n.isOut);
  const wordsOf = ({ entry, source }: Node): string => JSON.stringify([entry.day, source, entry.question, entry.state, entry.shown]);
  // A second version that a sync made of a note says something only where it differs.
  const said = new Set(own.filter((n) => !isCopyName(n.daily.basename)).map(wordsOf));
  const kept = own.filter((n) => n === at || !isCopyName(n.daily.basename) || !said.has(wordsOf(n)))
    .sort((a, b) => a.entry.day.localeCompare(b.entry.day) || Number(isCopyName(a.daily.basename)) - Number(isCopyName(b.daily.basename)) || a.daily.path.localeCompare(b.daily.path) || a.from - b.from);
  const [first] = kept.filter((n) => !reading.holderOf(n.source)).concat(kept);
  if (!first) return null;
  const line = await reading.bankLine(root || first.source);
  return {
    title: line?.text ?? first.entry.question,
    beginning: line ? await beginningOf(app, reading, line) : await rootText(app, reading, first),
    entries: kept.map((n) => ({ ...n.entry, about: { ...namedBy(n), pasted: n.pasted, daily: n.daily }, isHere: n === at, grewFrom: reading.holderOf(n.source)?.entry.day ?? null })),
    leftOut: nodes.length - own.length,
    unread: reading.unread,
  };
}

/** A question of a bank that came from an old note: the words around it there. */
async function beginningOf(app: App, reading: Reading, { text, origin, file }: { text: string; origin?: string; file: TFile }): Promise<AcrossDays['beginning']> {
  if (origin === undefined) return null;
  const from = app.metadataCache.getFirstLinkpathDest(origin, file.path);
  if (!from) return { shown: [], name: origin.split('/').at(-1) ?? origin, file: null, isGone: true, isHidden: false };
  const name = from.basename;
  if (reading.isOthers(from)) return { shown: [], name, file: from, isGone: false, isHidden: true };
  const around = await placeOfQuestion(app, from, text).catch(() => null);
  return { shown: around === null ? [] : shownOf(around), name, file: from, isGone: around === null, isHidden: false };
}

/** The paragraph that the first question was asked about: as it is now, or as it was pasted then. */
async function rootText(app: App, reading: Reading, { ref, daily, pasted }: Node): Promise<AcrossDays['beginning']> {
  const at = resolveRef(app, ref, daily.path);
  const name = at?.file.basename ?? ref.path.split('/').at(-1) ?? ref.path;
  // What was pasted stands in the owner's own note. What the other note says now is not theirs to be shown.
  if (at && reading.isOthers(at.file)) return { shown: shownOf(pasted), name, file: at.file, isGone: false, isHidden: true };
  const id = at?.blockId && small(at.blockId);
  const now = at && id ? (await paragraphTexts(app, at.file).catch(() => [])).find((t) => small(t.id) === id)?.text : undefined;
  const shown = shownOf(now ?? pasted);
  if (!shown.length && at && !at.blockId) return null;
  return { shown, name, file: at?.file ?? null, isGone: now === undefined && !!ref.blockId, isHidden: false };
}

/** Pure: the line of an entry in its note as it is now, or null when it is not there any more. */
export function lineOf(text: string, { question, sourceRef, nth }: Pick<ThreadEntry, 'question' | 'sourceRef' | 'nth'>): number | null {
  const same = sameAsks(standingAsks(text), { question, sourceRef });
  const ask = same[nth] ?? same.at(-1);
  if (ask) return ask.callout.start;
  const lines = text.replace(/\r/g, '').split('\n');
  const is = headingLines(lines);
  const heading = lines.findIndex((l, i) => is[i] && withoutIds(l).replace(/^\s*#+\s+/, '').trim() === question);
  return heading < 0 ? null : heading;
}
