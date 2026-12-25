// The questions the owner left open: asked by this plugin in a daily note, with nothing written under them. See
// docs/guide.md, "See the questions you left open".
//
// They are read when they are asked for and forgotten when the list closes. There is no index, so nothing can be stale,
// and nothing is done while nobody looks. Daily notes are read from the newest back, and only as far as is needed: a
// question is closed by what was written on its own day or on a LATER one, so once a day is read, what is open in it is
// known, however many years lie before it.
//
// One question is one row, wherever it stands: asked again, or in the copy that a sync tool made, it is the same.
//
// What changes while the list is open is read again: the one note, some moments later, from the editor when it is there.

import type { App, TFile } from 'obsidian';
import { sameAsks, standingAsks, withDue, withLetGo, withoutLetGo } from './asks';
import type { AskState, StandingAsk } from './asks';
import { dayIn, isCopyName, isTemplate } from './daily';
import { GRADUATED, RECORD, recordIn } from './graduation-record';
import { answeredKeys } from './links';
import { openView, staysWritten, textNow, writeNote } from './note-write';
import { excerptOf } from './place';
import { Refused } from './refusal';
import { formatRef, keyOfRef, linksNamed, parseRef, resolveRef } from './refs';
import { isSitting } from './target';

/** A question left open, and the note to write in. */
export interface LeftAsk {
  /** What makes it this question and no other, in whatever note it stands. */
  key: string;
  question: string;
  sourceRef: string;
  file: TFile;
  /** The owner's own words it was asked about, how they begin; empty for one from a bank. */
  about: string;
  /** It was asked again, and is answered in another note. */
  again?: true;
  /** The day that it is to come back on (due.ts). */
  due?: string;
  /** Which one it is, of those that are the same in its note. Without it, the last that is open. */
  nth?: { at: number; of: number };
}

/** What one daily note says. */
export interface DayFacts {
  asks: (Pick<LeftAsk, 'key' | 'question' | 'sourceRef' | 'about' | 'again' | 'due'> & { state: AskState })[];
  /** The questions that this note closes, for its own day and the days before. */
  closes: string[];
}

export interface Day {
  file: TFile;
  day: string;
  /** Null until it is read, or read again. */
  facts: DayFacts | null;
}

/** Pure: how many notes, from the first, are read together with every other note of their day. */
function certain(days: Day[]): number {
  const first = days.findIndex((d) => !d.facts);
  if (first < 0) return days.length;
  let n = first;
  while (n > 0 && days[n - 1]?.day === days[first]?.day) n--;
  return n;
}

/**
 * Pure: what is open, the newest first, as far as it is certain. `days` stand newest first. A question that was answered
 * and then asked again on a later day is open again: somebody picked it by hand.
 */
export function openIn(days: Day[]): LeftAsk[] {
  const out: LeftAsk[] = [];
  const passed = new Set<string>();
  const known = days.slice(0, certain(days));
  for (let i = 0; i < known.length;) {
    let next = i;
    while (next < known.length && known[next]?.day === known[i]?.day) next++;
    const today = known.slice(i, next);
    for (const { facts } of today) for (const key of facts?.closes ?? []) passed.add(key);
    for (const { file, facts } of today) {
      // The last one in a note was asked last.
      for (const { state, ...ask } of [...(facts?.asks ?? [])].reverse()) {
        if (state !== 'open' || passed.has(ask.key)) continue;
        passed.add(ask.key);
        out.push({ ...ask, file });
      }
    }
    i = next;
  }
  return out;
}

/** What the rows are read with. */
export interface Folders {
  sittingsFolder: string;
  bankFolder: string;
}

const EXCERPT = 90;
const ID_AT_END = /(?:^|\s)\^([A-Za-z0-9-]+)\s*$/;

/** The Bank questions with a role, such as the one a daily note closes with: a template asks them every day, and yesterday's is over. */
export async function closingKeys(app: App, bankFolder: string): Promise<Set<string>> {
  const keys = new Set<string>();
  for (const file of app.vault.getMarkdownFiles()) {
    if (!file.path.startsWith(`${bankFolder}/`) || !app.metadataCache.getFileCache(file)?.tags?.some((t) => t.tag.startsWith('#role/'))) continue;
    // Gone in this moment: then it asks nothing.
    const text = await app.vault.cachedRead(file).catch(() => '');
    for (const line of text.split('\n')) {
      const id = /#role\//.test(line) ? ID_AT_END.exec(line)?.[1] : undefined;
      if (id) keys.add(`${file.path}#^${id}`);
    }
  }
  return keys;
}

export function factsOf(app: App, file: TFile, text: string, { bankFolder }: Folders, closing: ReadonlySet<string>): DayFacts {
  const lines = text.split('\n');
  const isBank = (key: string): boolean => key.startsWith(`${bankFolder}/`);
  // One line of a bank is one question, also when its words were put better since. A paragraph has many.
  const keyOf = (question: string, sourceRef: string, here?: string): string => {
    const ref = parseRef(sourceRef);
    const at = ref && (ref.path === here ? `${file.path}#^${ref.blockId ?? ''}` : keyOfRef(app, ref, file.path));
    return at && isBank(at) ? at : `${at ?? sourceRef} ${question}`;
  };
  /** How the answer began that a follow-up came from, when it is in this note. */
  const cited = (sourceRef: string): string => {
    const ref = parseRef(sourceRef);
    if (!ref?.blockId || resolveRef(app, ref, file.path)?.file !== file) return '';
    const last = lines.findIndex((l) => ID_AT_END.exec(l)?.[1] === ref.blockId);
    let first = last;
    while (first > 0 && lines[first - 1]?.trim() && !/^\s*>/.test(lines[first - 1] ?? '')) first--;
    return last < 0 ? '' : lines.slice(first, last + 1).join(' ').replace(ID_AT_END, '');
  };
  const asks = standingAsks(text).flatMap((ask) => {
    const key = keyOf(ask.question, ask.sourceRef);
    return closing.has(key) ? [] : [{ key, question: ask.question, sourceRef: ask.sourceRef, state: ask.state, about: excerptOf(ask.pasted || cited(ask.sourceRef), EXCERPT), ...(ask.again ? { again: ask.again } : {}), ...(ask.due ? { due: ask.due } : {}) }];
  });
  const cache = app.metadataCache.getFileCache(file);
  // "A source is answered when any block carries an `answers` link to it": so for a bank, whose source is one question.
  const linked = answeredKeys(app, file).filter(isBank);
  // What graduated is in no note any more, and its question was answered all the same.
  const record = recordIn(cache?.frontmatter?.[RECORD]);
  const out = (record?.pieces ?? []).flatMap((p) => p.asks).filter((a) => !a.open).flatMap((a) => {
    const [ask] = standingAsks(a.ask);
    return ask ? [keyOf(ask.question, a.from ? formatRef(parseRef(a.from) ?? { path: a.from }) : ask.sourceRef, record?.note)] : [];
  });
  // Until 0.11.0 a graduation left no record, only the name of the piece.
  const old = record ? [] : linksNamed(cache, GRADUATED).flatMap((l) => {
    const piece = resolveRef(app, { path: parseRef(l.link)?.path ?? '' }, file.path)?.file;
    return piece ? answeredKeys(app, piece).filter(isBank) : [];
  });
  return { asks, closes: [...asks.filter((a) => a.state !== 'open').map((a) => a.key), ...linked, ...out, ...old] };
}

/** No work goes on longer than this without a break for the keys of whoever is typing. */
const SLICE_MS = 8;
/** What is open is counted anew when an eighth more notes are read. */
const LOOK_EACH = 8;
/** How often a long reading says what it has. */
const SAY_MS = 200;
/** Letters come one after the other: the note is read once after some of them. */
const AGAIN_MS = 120;

/** What became of a question that was open a moment ago. */
export type Became = 'open' | 'written' | 'let go' | 'answered elsewhere' | 'gone';

export class LeftOpen {
  private days: Day[] = [];
  private closing: ReadonlySet<string> = new Set();
  private isClosingOld = true;
  /** Everything down to here was read once, and is read again before anything is said. */
  private down = 0;
  private wanted = 0;
  private found: LeftAsk[] = [];
  private isWorking = false;
  private isStopped = false;
  private timer = 0;
  private readonly dirty = new Set<TFile>();
  private isListOld = true;

  /** `changed` is called when there is something new to show, and when the work is done. */
  constructor(private readonly app: App, private readonly folders: Folders, private readonly changed: () => void) {}

  /** Read until this many are found, or all there are. */
  want(count: number): void {
    this.wanted = Math.max(this.wanted, count);
    void this.work();
  }

  get rows(): readonly LeftAsk[] {
    return this.found;
  }

  /** Whether every daily note is read. */
  get isAll(): boolean {
    return !this.isListOld && this.days.every((d) => d.facts);
  }

  /** Whether what the rows say is what the notes said a moment ago. */
  get isSettled(): boolean {
    return !this.isWorking && !this.timer;
  }

  stop(): void {
    this.isStopped = true;
    window.clearTimeout(this.timer);
  }

  /** A note was changed: saved, typed in, or read by Obsidian's index. */
  noteChanged(file: TFile): void {
    if (file.path.startsWith(`${this.folders.bankFolder}/`)) this.isClosingOld = true;
    else if (!isSitting(file, this.folders.sittingsFolder)) return;
    else this.dirty.add(file);
    this.soon();
  }

  /** Notes came, went or have another name. A question is known by its source, so then every note is read again. */
  notesMoved(paths: string[]): void {
    const { sittingsFolder, bankFolder } = this.folders;
    if (paths.some((p) => p.startsWith(`${bankFolder}/`) || p === bankFolder)) {
      this.isClosingOld = true;
      for (const d of this.days) d.facts = null;
    } else if (!paths.some((p) => p.startsWith(`${sittingsFolder}/`) || p === sittingsFolder)) return;
    // A question can cite an answer in its own note, whose name is then a part of it.
    for (const d of this.days) if (paths.includes(d.file.path)) d.facts = null;
    this.isListOld = true;
    this.soon();
  }

  /** What became of a question, by the notes as they were read last. */
  became(ask: LeftAsk): Became {
    if (this.found.some((f) => f.key === ask.key)) return 'open';
    const here = this.days.find((d) => d.file.path === ask.file.path)?.facts?.asks.filter((a) => a.key === ask.key) ?? [];
    return (['let go', 'written'] as const).find((s) => here.some((a) => a.state === s)) ?? (here.length ? 'answered elsewhere' : 'gone');
  }

  private soon(): void {
    if (this.isStopped || this.timer) return;
    this.timer = window.setTimeout(() => {
      this.timer = 0;
      void this.work();
    }, AGAIN_MS);
  }

  /** The daily notes, newest first, with what is known of those that are where they were. */
  private list(): void {
    const { sittingsFolder } = this.folders;
    const known = new Map(this.days.map((d) => [d.file, d]));
    const read = new Set(this.days.slice(0, this.down).map((d) => d.file));
    const dayOf = dayIn(this.app, sittingsFolder);
    this.days = this.app.vault.getMarkdownFiles()
      .filter((file) => isSitting(file, sittingsFolder) && !isTemplate(this.app, file.path))
      .map((file) => ({ file, day: dayOf(file), facts: known.get(file)?.facts ?? null }))
      .sort((a, b) => (a.day === b.day ? Number(isCopyName(a.file.basename)) - Number(isCopyName(b.file.basename)) || a.file.path.localeCompare(b.file.path) : a.day < b.day ? 1 : -1));
    this.down = this.days.findLastIndex((d) => read.has(d.file)) + 1;
    this.isListOld = false;
  }

  /** One note after another, newest first, until there is enough; and again what was read before and changed. */
  private async work(): Promise<void> {
    if (this.isWorking || this.isStopped) return;
    this.isWorking = true;
    let since = performance.now();
    let said = since;
    let looked = 0;
    try {
      for (;;) {
        if (this.isListOld) this.list();
        if (this.isClosingOld) {
          this.isClosingOld = false;
          const now = await closingKeys(this.app, this.folders.bankFolder);
          if (now.size !== this.closing.size || [...now].some((k) => !this.closing.has(k))) for (const d of this.days) d.facts = null;
          this.closing = now;
        }
        if (this.dirty.size) for (const d of this.days) if (this.dirty.has(d.file)) d.facts = null;
        this.dirty.clear();
        const next = this.days.findIndex((d) => !d.facts);
        const day = this.days[next];
        if (!day) break;
        // To look after each note would be as much work as the square of them.
        if (next >= this.down && next >= looked + looked / LOOK_EACH) {
          looked = next;
          this.found = openIn(this.days);
          if (this.found.length >= this.wanted) break;
          if (performance.now() - said > SAY_MS) {
            said = performance.now();
            this.changed();
          }
        }
        const facts = await this.read(day.file);
        if (this.isStopped) return;
        // Changed while it was read: once more, and the loop comes back to it.
        if (!this.dirty.has(day.file)) day.facts = facts;
        this.down = Math.max(this.down, next + 1);
        if (performance.now() - since > SLICE_MS) {
          await new Promise((resolve) => { window.setTimeout(resolve, 0); });
          if (this.isStopped) return;
          since = performance.now();
        }
      }
      this.found = openIn(this.days);
    } finally {
      this.isWorking = false;
    }
    this.changed();
  }

  private async read(file: TFile): Promise<DayFacts> {
    // Obsidian's index says whether there is a quote at all. A note in an editor can be ahead of it.
    const cache = this.app.metadataCache.getFileCache(file);
    const isOpen = openView(this.app, file) !== null;
    const has = isOpen || !cache || (cache.sections ?? []).some((s) => s.type === 'callout' || s.type === 'blockquote');
    try {
      return factsOf(this.app, file, has ? await textNow(this.app, file) : '', this.folders, this.closing);
    } catch {
      // Gone, or not to be read now. The other notes still say what they say; a change of this one is told to us.
      return { asks: [], closes: [] };
    }
  }
}

// ---------------------------------------------------------------------------
// Acts: each looks at the text again inside the change that writes it.

const ATTEMPTS = 4;
const PAUSE_MS = 150;

/** Pure: that question in this text, when it is still open; the last, when it stands there twice. Else why not, for the owner. */
export function stillOpen(text: string, ask: LeftAsk): StandingAsk {
  const same = sameAsks(standingAsks(text), ask);
  const { basename } = ask.file;
  const { nth } = ask;
  if (nth && same.length > 1 && nth.of !== same.length) throw new Refused(`This question stands in ${basename} more than once, and the note changed. Nothing was changed. Try again.`);
  const meant = nth ? same.slice(nth.at, nth.at + 1) : same;
  const open = meant.filter((a) => a.state === 'open').at(-1);
  if (open) return open;
  if (meant.some((a) => a.state === 'let go')) throw new Refused(`This question was let go already, in ${basename}.`);
  throw new Refused(same.length ? `There are words under this question now, in ${basename}. Nothing was changed.` : `This question is not in ${basename} any more. Nothing was changed.`);
}

const LOST = (ask: LeftAsk): string => `${ask.file.basename} changed at that moment, so nothing was kept of this. Try again.`;

async function change(app: App, ask: LeftAsk, to: (text: string) => string, holds: (same: StandingAsk[]) => boolean): Promise<void> {
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    if (attempt > 1) await new Promise((resolve) => { window.setTimeout(resolve, PAUSE_MS); });
    if (await writeNote(app, ask.file, to) && await staysWritten(app, ask.file, (text) => holds(sameAsks(standingAsks(text), ask)))) return;
  }
  throw new Refused(LOST(ask));
}

/**
 * Let a question go: `> let go: 2026-03-01` in its callout. The question stays where it is, to be read; nothing of the
 * owner's is changed. Refuses when it is not open by now.
 */
export async function letGo(app: App, ask: LeftAsk, day: string): Promise<void> {
  let done = false;
  await change(app, ask, (text) => {
    // Written, and then put back by a sync that had read the note before: the second try finds it open. Written and there: not twice.
    if (done && sameAsks(standingAsks(text), ask).some((a) => a.state === 'let go')) return text;
    done = true;
    return withLetGo(text, stillOpen(text, ask), day);
  }, (same) => same.some((a) => a.state === 'let go'));
}

/** Take that line out again. */
export async function putBack(app: App, ask: LeftAsk): Promise<void> {
  let done = false;
  await change(app, ask, (text) => {
    const same = sameAsks(standingAsks(text), ask);
    const gone = same.filter((a) => a.state === 'let go').at(-1);
    if (gone) {
      done = true;
      return withoutLetGo(text, gone);
    }
    if (done || same.length) return text;
    throw new Refused(`This question is not in ${ask.file.basename} any more. Nothing was changed.`);
  }, (same) => same.length > 0 && !same.some((a) => a.state === 'let go'));
}

/** Set the day that a question comes back on, or take it away with null. Refuses when it is not open by now. */
export async function setDay(app: App, ask: LeftAsk, day: string | null): Promise<void> {
  await change(app, ask, (text) => {
    const meant = stillOpen(text, ask);
    // The same question twice is one question, with one day. From the bottom up: the lines above stay where they are.
    return sameAsks(standingAsks(text), ask).filter((a) => a.state === 'open').reverse()
      .reduce((now, a) => withDue(now, a, a.callout.start === meant.callout.start ? day : null), text);
  }, (same) => same.filter((a) => a.state === 'open').every((a) => !a.due || a.due === day) && (day === null || same.some((a) => a.due === day)));
}
