// The questions that wait for a day, and the ones whose day has come. See docs/guide.md, "Ask a question on another day".
//
// The day stands in the question itself: `> due: 2027-03-12`. Nothing else is kept, so nothing can be stale: the notes are
// read when a daily note is made and when questions are drawn. A question whose day has come is asked once more, in the note
// of that day or of a later one. From then on it is a question like any other: it never comes a second time by itself, and
// no number says how many there are.

import type { App, CachedMetadata, TFile } from 'obsidian';
import { dayIn, isCopyName, isTemplate } from './daily';
import { closingKeys, factsOf } from './left-open';
import type { DayFacts, Folders, LeftAsk } from './left-open';
import { openNotes, textNow } from './note-write';
import { parseRef } from './refs';
import { isSitting } from './target';

/** A question that has a day. */
export interface DueAsk extends LeftAsk {
  due: string;
}

export interface DueNow {
  /** Their day has come, the latest day first. */
  back: DueAsk[];
  /** These, and those whose day is still to come. */
  all: DueAsk[];
  /** Their keys. No other way of asking takes them meanwhile. */
  keys: Set<string>;
}

/** A daily note and what it says. */
export interface DueDay {
  file: TFile;
  day: string;
  facts: DayFacts;
}

/** Pure: which questions wait or are due on `today`. `days` are all notes that name one of them, in any order. */
export function dueIn(days: DueDay[], today: string): DueNow {
  const all: DueAsk[] = [];
  const back: DueAsk[] = [];
  const keys = new Set<string>();
  const newest = [...days].sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : a.file.path < b.file.path ? -1 : 1));
  for (const { file, day, facts } of newest) {
    const { asks } = facts;
    for (const [i, { state, due, ...ask }] of [...asks.entries()].reverse()) {
      if (state !== 'open' || !due || keys.has(ask.key)) continue;
      const isClosed = (a: DayFacts['asks'][number]): boolean => a.key === ask.key && a.state !== 'open';
      // In its own note, an answer that stands above it is from before.
      const isClosedHere = asks.slice(i + 1).some(isClosed) || (facts.closes.includes(ask.key) && !asks.slice(0, i).some(isClosed));
      // Asked on its day or later: it came back. That is so for the Ask itself, when its day had come already.
      const isOver = isClosedHere || newest.some((d) => (d.file !== file && d.day >= day && d.facts.closes.includes(ask.key)) || (d.day >= due && d.facts.asks.some((a) => a.key === ask.key)));
      if (isOver) continue;
      keys.add(ask.key);
      all.push({ ...ask, file, due });
      if (due <= today && day < today) back.push({ ...ask, file, due });
    }
  }
  return { all, back: back.sort((a, b) => (a.due < b.due ? 1 : a.due > b.due ? -1 : 0)), keys };
}

const HAS_DAY = /^>\s*due:\s*\d/im;
/** No work goes on longer than this without a break for the keys of whoever is typing. */
const SLICE_MS = 8;

/**
 * Whether a note can hold an open question with a day, by Obsidian's index alone. A question and its source are two lines, so
 * one with a day has three at least; and words with an id right below it are its answer. Reading every daily note took 1.5 s
 * after a start (1,500 notes, 2026-12-25).
 */
const mayHaveDay = ({ sections = [] }: CachedMetadata): boolean =>
  sections.some(({ type, position }, i) => (type === 'callout' || type === 'blockquote') && position.end.line - position.start.line >= 2 && !(sections[i + 1]?.type === 'paragraph' && sections[i + 1]?.id));

/** Whether a note names one of these: in a link, or in its properties, where a graduation leaves its record. */
function names(cache: CachedMetadata, ids: string[]): boolean {
  const links = [...(cache.links ?? []), ...(cache.embeds ?? []), ...(cache.frontmatterLinks ?? [])].map((l) => l.link);
  const said = cache.frontmatter ? JSON.stringify(cache.frontmatter) : '';
  return ids.some((id) => said.includes(id) || links.some((l) => l.includes(id)));
}

/** The same, read from the notes, for the daily note of `today`. */
export async function dueOn(app: App, folders: Folders, today: string): Promise<DueNow> {
  let since = performance.now();
  const rest = async (): Promise<void> => {
    if (performance.now() - since <= SLICE_MS) return;
    await new Promise((resolve) => { window.setTimeout(resolve, 0); });
    since = performance.now();
  };
  // A note in a pane, or one that Obsidian has not read yet, is read here.
  const open = openNotes(app);
  const indexOf = (file: TFile): CachedMetadata | null => (open.has(file.path) ? null : app.metadataCache.getFileCache(file));
  // Gone in this moment: then it says nothing.
  const textOf = (file: TFile): Promise<string> => textNow(app, file).catch(() => '');
  const notes: TFile[] = [];
  const withDay = new Map<TFile, string>();
  for (const file of app.vault.getMarkdownFiles()) {
    if (!isSitting(file, folders.sittingsFolder) || isTemplate(app, file.path) || isCopyName(file.basename)) continue;
    notes.push(file);
    const cache = indexOf(file);
    if (!cache || mayHaveDay(cache)) {
      const text = await textOf(file);
      if (HAS_DAY.test(text)) withDay.set(file, text);
    }
    await rest();
  }
  if (withDay.size === 0) return { all: [], back: [], keys: new Set() };
  const closing = await closingKeys(app, folders.bankFolder);
  const dayOf = dayIn(app, folders.sittingsFolder);
  const days: DueDay[] = [];
  const ids = new Set<string>();
  for (const [file, text] of withDay) {
    const facts = factsOf(app, file, text, folders, closing);
    days.push({ file, day: dayOf(file), facts });
    // What another note would have to name to ask or close the same question.
    for (const a of facts.asks) if (a.due) ids.add(parseRef(a.sourceRef)?.blockId ?? (a.sourceRef.split('/').at(-1) || a.sourceRef));
    await rest();
  }
  for (const file of notes) {
    const cache = indexOf(file);
    if (!withDay.has(file) && (!cache || names(cache, [...ids]))) days.push({ file, day: dayOf(file), facts: factsOf(app, file, await textOf(file), folders, closing) });
    await rest();
  }
  return dueIn(days, today);
}
