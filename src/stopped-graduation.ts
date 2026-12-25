// A graduation that was stopped half way, by a crash or a phone that closes the app.
//
// The Pieces are made first, then the daily note gives up its words, and then links in other notes follow. A stop leaves
// the words in both notes (8 of 32, 2026-12-25), or links that lead to nothing. The press had said what it wanted. So that
// is written down before the first Piece is made, in a file of its own beside the settings, and taken away at the end.
// When the file is there at a start, what is left is done: the daily note's own record says which of the two it is.
//
// Finished and not undone: on two devices that share a vault both would come to the same notes, where one that deletes a
// copy could delete what the other has just moved.

import type { App, TFile } from 'obsidian';
import { sameAsks, wholeAsks } from './asks';
import { followLinks, graduate, idsIn, pathOf } from './graduation';
import type { PieceChoice } from './graduation';
import { idsOf, partsOf, pathIn, questionOf, recordIn, RECORD } from './graduation-record';
import type { OutPiece } from './graduation-record';
import { readProperties } from './properties';
import { Refused } from './refusal';
import { threadsOf } from './threads';

/** One Piece that was asked for: its first question, and which of its equals in the note that is. */
interface Wanted {
  question: string;
  sourceRef: string;
  nth: number;
  title: string;
  folder: string;
  path: string;
  headings?: string[];
}

interface Intent {
  daily: string;
  pieces: Wanted[];
}

/** The last one, and those that were stopped before it and are not finished. */
interface Written extends Intent {
  earlier?: Intent[];
}

/** What came of one. `isLeft`: there is something to do still, at the next start. */
interface Outcome {
  said: string | null;
  isLeft?: boolean;
}

const STOPPED = 'Obsidian was closed in the middle of a graduation';
const quoted = (names: string[]): string => [...new Set(names)].map((n) => `“${n}”`).join(' and ');

/** Obsidian reads some hundred notes a second. Until it has, a link to the words can be in a note it does not know. */
const LOOK_MS = 50;
const READ_ALL_MS = 60_000;

const isWanted = (v: unknown): v is Wanted => {
  const w = v as Wanted | null;
  return !!w && [w.question, w.sourceRef, w.title, w.folder, w.path].every((t) => typeof t === 'string') && typeof w.nth === 'number' && (w.headings === undefined || (Array.isArray(w.headings) && w.headings.every((h) => typeof h === 'string')));
};

const isIntent = (v: unknown): v is Intent => {
  const i = v as Intent | null;
  return !!i && typeof i.daily === 'string' && Array.isArray(i.pieces) && i.pieces.length > 0 && i.pieces.every(isWanted);
};

function intentsIn(text: string): Intent[] {
  try {
    const said = JSON.parse(text) as Written | null;
    if (!isIntent(said)) return [];
    const { earlier, daily, pieces } = said;
    return [...(Array.isArray(earlier) ? earlier.filter(isIntent) : []), { daily, pieces }];
  } catch {
    return []; // Stopped while it was written: then no Piece was made.
  }
}

const isSame = (a: Intent, b: Intent): boolean => JSON.stringify([a.daily, a.pieces]) === JSON.stringify([b.daily, b.pieces]);

export class StoppedGraduation {
  /** One change of the file after the other. */
  private changing: Promise<unknown> = Promise.resolve();

  constructor(private readonly app: App, private readonly path: string) {}

  /** Do a graduation, with a note of it for as long as it takes. */
  async during<T>(daily: TFile, snapshot: string, choices: PieceChoice[], job: () => Promise<T>): Promise<T> {
    const asks = wholeAsks(snapshot);
    const pieces = choices.flatMap(({ thread: { asks: [root] }, title, folder, headings }): Wanted[] => (root ? [{
      question: root.question, sourceRef: root.sourceRef, nth: sameAsks(asks, root).findIndex((a) => a.callout.start === root.callout.start),
      title, folder, path: pathOf(folder, title), ...(headings ? { headings } : {}),
    }] : []));
    const intent: Intent = { daily: daily.path, pieces };
    // Without the note the graduation is as safe as it was: no word is lost, and some can stand twice.
    await this.change((all) => [...all, intent]).catch(() => {});
    try {
      return await job();
    } finally {
      await this.forget(intent);
    }
  }

  /** Finish what a stop left half done. Returns what to say, or null when there was nothing to do. */
  async goOn(isOver: () => boolean = () => false): Promise<string | null> {
    const { adapter } = this.app.vault;
    if (!(await adapter.exists(this.path))) return null;
    const intents = intentsIn(await adapter.read(this.path));
    if (intents.length === 0) await this.change((all) => all);
    const said: string[] = [];
    for (const intent of intents) {
      const outcome = await this.finish(intent, isOver);
      if (!outcome) return null;
      if (outcome.said) said.push(outcome.said);
      if (!outcome.isLeft) await this.forget(intent);
    }
    return said.join('\n') || null;
  }

  /** Null when Obsidian is closing: then nothing was done. */
  private async finish(intent: Intent, isOver: () => boolean): Promise<Outcome | null> {
    const { vault } = this.app;
    const { daily: path, pieces } = intent;
    const isThere = pieces.map((p) => vault.getFileByPath(p.path) !== null);
    const names = quoted(pieces.map((p) => p.title.trim()));
    const day = path.replace(/^.*\/|\.md$/g, '');
    const compare = (why: string): Outcome => ({ said: `${STOPPED}, and it could not be finished, because ${why}. Compare “${day}” with ${names}, and delete what stands twice.` });
    const daily = vault.getFileByPath(path);
    if (!daily) return { said: isThere.includes(true) ? `${STOPPED}, and it could not be finished, because “${day}” is deleted or has another name. Its words can stand in ${names} too. If they stand twice, delete one of the two.` : null };
    const out = await this.outOf(daily, pieces);
    if (out.length) return this.finishLinks(daily, out);
    if (!isThere.includes(true)) return { said: null };
    // They are made in their order, so one before another that is there was made too.
    if (isThere.lastIndexOf(true) > isThere.indexOf(false) && isThere.includes(false)) return compare('a piece is not there any more');
    if (!(await this.hasReadAll(isOver))) return null;
    try {
      await this.finishWords(daily, pieces);
    } catch (e) {
      if (e instanceof Refused) return compare('a note was changed since');
      throw e;
    }
    // Once more by the words of the notes: the index can be older than they are.
    const { said, isLeft } = await this.finishLinks(daily, await this.outOf(daily, pieces));
    return isLeft ? { said, isLeft } : { said: `${STOPPED}. It is finished now: the words from ${day} are in ${names}.` };
  }

  /** Those of the wanted Pieces that the daily note has given its words to, as its record has them. */
  private async outOf(daily: TFile, pieces: Wanted[]): Promise<OutPiece[]> {
    let held: unknown;
    try {
      held = readProperties(partsOf(await this.app.vault.read(daily)).yaml)[RECORD];
    } catch {
      return [];
    }
    const record = recordIn(held)?.pieces ?? [];
    return pieces.flatMap((p) => record.find((r) => `${pathIn(r.piece)}.md` === p.path)
      ?? record.find((r) => r.title === p.title.trim() && r.asks[0] && questionOf(r.asks[0]) === p.question) ?? []);
  }

  private async finishWords(daily: TFile, pieces: Wanted[]): Promise<void> {
    const { vault, metadataCache } = this.app;
    const text = await vault.read(daily);
    const threads = threadsOf(text, (link) => metadataCache.getFirstLinkpathDest(link, daily.path)?.path === daily.path);
    const asks = wholeAsks(text);
    const choices = pieces.flatMap((p): PieceChoice[] => {
      const root = sameAsks(asks, p)[p.nth];
      const thread = threads.find((t) => t.asks[0]?.callout.start === root?.callout.start);
      return root && thread ? [{ thread, title: p.title, folder: p.folder, ...(p.headings ? { headings: p.headings } : {}) }] : [];
    });
    if (choices.length < pieces.length) throw new Refused('a question is not there any more');
    await graduate(this.app, daily, text, choices, { fillsEmpty: true });
  }

  /** The words have left the daily note. A link follows only to where they stand now. */
  private async finishLinks(daily: TFile, out: OutPiece[]): Promise<Outcome> {
    const { vault } = this.app;
    const here = new Set(idsIn(await vault.read(daily)));
    const moved = new Map<string, string>();
    const lost = new Set<string>();
    for (const piece of out) {
      const link = pathIn(piece.piece);
      const file = vault.getFileByPath(`${link}.md`);
      const there = new Set(file ? idsIn(await vault.read(file)) : []);
      for (const id of idsOf(piece)) {
        if (here.has(id)) continue;
        if (there.has(id)) moved.set(id, link);
        else lost.add(id);
      }
    }
    const { followed, unsaved, dead } = await followLinks(this.app, daily, moved, lost);
    const names = quoted(out.map((p) => p.title));
    const said = [
      followed.length ? `It is finished now: the links to the words from ${daily.basename} lead to ${names}.` : '',
      unsaved.length ? `Links in ${quoted(unsaved)} could not be saved. They lead to ${daily.basename}, and the words are in ${names} now. This is tried again when Obsidian starts.` : '',
      dead.length ? `Links in ${quoted(dead)} were not changed: they lead to words that left ${daily.basename} and are not in ${names} any more.` : '',
    ].filter(Boolean);
    return { said: said.length ? [`${STOPPED}.`, ...said].join(' ') : null, isLeft: unsaved.length > 0 };
  }

  private async hasReadAll(isOver: () => boolean): Promise<boolean> {
    const { vault, metadataCache } = this.app;
    for (const until = Date.now() + READ_ALL_MS; !isOver(); await new Promise((resolve) => { window.setTimeout(resolve, LOOK_MS); })) {
      if (Date.now() > until || vault.getMarkdownFiles().every((f) => metadataCache.getFileCache(f))) return true;
    }
    return false;
  }

  private forget(intent: Intent): Promise<void> {
    return this.change((all) => all.filter((i) => !isSame(i, intent))).catch(() => {});
  }

  private change(to: (all: Intent[]) => Intent[]): Promise<void> {
    const { adapter } = this.app.vault;
    const changed = this.changing.then(async () => {
      const isThere = await adapter.exists(this.path);
      const all = to(isThere ? intentsIn(await adapter.read(this.path)) : []);
      const last = all.at(-1);
      if (last) await adapter.write(this.path, JSON.stringify({ ...last, ...(all.length > 1 ? { earlier: all.slice(0, -1) } : {}) } satisfies Written));
      else if (isThere) await adapter.remove(this.path);
    });
    this.changing = changed.catch(() => {});
    return changed;
  }
}
