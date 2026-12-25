// Questions that the owner asked themselves in old daily notes, in their own words. See docs/guide.md, "Collect questions
// from your old notes".
//
// Only daily notes are looked at: a question in an essay is asked of its reader. They come by chance and not by date,
// because the ones from last week are not forgotten. The notes are read when the list is open, one after another, and only
// as many as it takes; nothing is done at a start, and no index is kept. A question is known by its words, so it is offered
// once, wherever it stands.

import type { App, CachedMetadata, TFile } from 'obsidian';
import { withoutIds } from './blocks';
import { dailyNotesOf, dayIn, isCopyName, isTemplate } from './daily';
import { isAnswer, isLetter, isOfMyself, ownQuestionsIn, wordsOfQuestion } from './own-question';
import { isDrawn } from './paragraphs';
import { isNotOwn, pageOf } from './read-again';
import { virtualId } from './refs';
import { isSitting } from './target';

export interface FoundQuestion {
  /** Its words, without case and signs. */
  key: string;
  /** What is written down when it is refused: made from its words, and does not say them. */
  id: string;
  question: string;
  file: TFile;
  /** The words around it, how they end and how they go on. */
  about: string;
}

export interface OwnRules {
  sittingsFolder: string;
  /** As 2026-12-25. Today's questions are not forgotten yet. */
  today: string;
  /** The words of every question that a bank has. */
  held: ReadonlySet<string>;
  /** The ids of those that are not to be offered. */
  refused: ReadonlySet<string>;
}

/** No work goes on longer than this without a break for whoever is typing. */
const SLICE_MS = 8;
/** How often a long reading says what it has. */
const SAY_MS = 200;
const AROUND = 70;
/** Obsidian reads the notes after a first start for a minute or more. How often it is looked at, and how long without a step forward. */
const INDEX_MS = 150;
const NO_STEP_MS = 60_000;

interface Block {
  /** Without the marks of a list. */
  text: string;
  /** What stands right under it. */
  below: string;
}

const itemText = (lines: string[]): string => lines.join('\n').replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '');

/** The paragraphs of a note and the items of its lists, as Obsidian's index has them. A question with items under it has its answer there. */
function blocksIn(text: string, cache: CachedMetadata | null): Block[] {
  const lines = text.replace(/\r/g, '').split('\n');
  const slice = (from: number, to: number): string[] => lines.slice(from, to + 1);
  const sections = cache?.sections ?? [];
  const items = cache?.listItems ?? [];
  const out: Block[] = [];
  let isToSomebody = false;
  for (const [n, { type, position: { start, end } }] of sections.entries()) {
    if (type === 'heading') isToSomebody = false;
    const words = slice(start.line, end.line).join('\n');
    if (type === 'paragraph') isToSomebody ||= isLetter(words);
    if (isToSomebody) continue;
    const next = sections[n + 1];
    if (type === 'paragraph') out.push({ text: words, below: next?.type === 'paragraph' ? slice(next.position.start.line, next.position.end.line).join('\n') : '' });
    if (type !== 'list') continue;
    const here = items.filter((i) => i.position.start.line >= start.line && i.position.end.line <= end.line);
    const own = here.map((item, i) => itemText(slice(item.position.start.line, Math.min(item.position.end.line, (here[i + 1]?.position.start.line ?? Infinity) - 1))));
    for (const [i, item] of here.entries()) {
      if (item.task === undefined && !here.some((c) => c.parent === item.position.start.line)) out.push({ text: own[i] ?? '', below: own[i + 1] ?? '' });
    }
  }
  return out.map((b) => ({ text: withoutIds(b.text), below: isAnswer(b.below) ? b.below : '' }));
}

/** The words of a block before a question and after it, cut between words. */
function aroundOf(text: string, question: string): string {
  const words = pageOf(text).join(' ').replace(/\s+/g, ' ');
  const at = words.indexOf(question);
  if (at < 0) return '';
  const before = Array.from(words.slice(0, at).trim());
  const after = Array.from(words.slice(at + question.length).trim());
  const end = before.length > AROUND ? `…${before.slice(-AROUND).join('').replace(/^\S*\s/, '')}` : before.join('');
  const begin = after.length > AROUND ? `${after.slice(0, AROUND).join('').replace(/\s\S*$/, '')}…` : after.join('');
  // An ellipsis for the question itself, which stands above.
  return [end, begin].filter(Boolean).join(' … ');
}

const questionsIn = (text: string, cache: CachedMetadata | null): { question: string; block: string }[] =>
  blocksIn(text, cache).flatMap((b) => ownQuestionsIn(b.text, b.below).map((question) => ({ question, block: b.text })));

/** The paragraph that a question stands in now, or null when the note does not have it. */
export async function placeOfQuestion(app: App, file: TFile, question: string): Promise<string | null> {
  const key = wordsOfQuestion(question);
  const text = await app.vault.cachedRead(file);
  return questionsIn(text, app.metadataCache.getFileCache(file)).find((q) => wordsOfQuestion(q.question) === key)?.block ?? null;
}

export class OwnQuestions {
  readonly rows: FoundQuestion[] = [];
  /** For when each note has shown one: the others of a note, and those that do not speak of their writer. */
  private readonly later: [FoundQuestion[], FoundQuestion[]] = [[], []];
  private readonly known = new Set<string>();
  private files: TFile[] | null = null;
  /** Those that Obsidian has not read yet. */
  private unread: TFile[] = [];
  private isGivenUp = false;
  private rules: OwnRules | null = null;
  private wanted = 0;
  private isWorking = false;
  private isStopped = false;

  /** `changed` is called when there is something new to show, and when the work is done. */
  constructor(private readonly app: App, private readonly rulesNow: () => Promise<OwnRules>, private readonly changed: () => void, private readonly random: () => number = Math.random) {}

  want(count: number): void {
    this.wanted = Math.max(this.wanted, count);
    void this.work();
  }

  get isAll(): boolean {
    return this.files?.length === 0 && this.unread.length === 0 && !this.isGivenUp && this.later.every((l) => l.length === 0);
  }

  get isSettled(): boolean {
    return !this.isWorking;
  }

  stop(): void {
    this.isStopped = true;
  }

  private async work(): Promise<void> {
    if (this.isWorking || this.isStopped) return;
    this.isWorking = true;
    let since = performance.now();
    let said = since;
    try {
      this.rules ??= await this.rulesNow();
      const { rules } = this;
      this.files ??= await this.list(rules);
      while (this.rows.length < this.wanted && !this.isStopped) {
        const file = this.pick(this.files);
        if (!file) {
          if (this.unread.length) {
            await this.nextRead(this.files);
            since = performance.now();
            continue;
          }
          const rest = this.later.find((l) => l.length);
          if (!rest) break;
          this.rows.push(...rest.splice(0));
          continue;
        }
        // Gone in this moment: then it asks nothing.
        const text = this.app.metadataCache.getFileCache(file) ? await this.app.vault.cachedRead(file).catch(() => '') : '';
        // Asked for after the text: the index has nothing of a note in the moment that Obsidian reads it anew.
        const cache = this.app.metadataCache.getFileCache(file);
        if (!cache) {
          this.unread.push(file);
          continue;
        }
        if (isDrawn(this.app, file) && !isNotOwn(this.app, file)) this.look(file, questionsIn(text, cache), rules);
        if (performance.now() - since > SLICE_MS) {
          if (performance.now() - said > SAY_MS) {
            said = performance.now();
            this.changed();
          }
          await new Promise((resolve) => { window.setTimeout(resolve, 0); });
          since = performance.now();
        }
      }
    } finally {
      this.isWorking = false;
      if (!this.isStopped) this.changed();
    }
  }

  /** Wait until Obsidian has read more of the notes, and put these among `files`. */
  private async nextRead(files: TFile[]): Promise<void> {
    const { vault, metadataCache } = this.app;
    this.changed();
    for (const until = performance.now() + NO_STEP_MS; !this.isStopped && this.unread.length;) {
      await new Promise((resolve) => { window.setTimeout(resolve, INDEX_MS); });
      const now = this.unread.filter((f) => vault.getFileByPath(f.path));
      this.unread = now.filter((f) => !metadataCache.getFileCache(f));
      files.push(...now.filter((f) => metadataCache.getFileCache(f)));
      if (files.length) return;
      if (performance.now() < until) continue;
      this.isGivenUp = true;
      this.unread = [];
    }
  }

  /** One of them by chance, taken out. */
  private pick<T>(from: T[]): T | undefined {
    const at = Math.floor(this.random() * from.length);
    const last = from.pop();
    if (last === undefined || at >= from.length) return last;
    const picked = from[at];
    from[at] = last;
    return picked;
  }

  private async list({ sittingsFolder, today, held }: OwnRules): Promise<TFile[]> {
    const { app } = this;
    for (const key of held) this.known.add(key);
    // A question that the template asks each day was not asked by anybody on that day.
    const template = dailyNotesOf(app)?.template.replace(/^\/+|\.md$/g, '');
    const file = template ? app.vault.getFileByPath(`${template}.md`) : null;
    for (const until = performance.now() + NO_STEP_MS; file && !app.metadataCache.getFileCache(file) && !this.isStopped && performance.now() < until;) await new Promise((resolve) => { window.setTimeout(resolve, INDEX_MS); });
    if (file) for (const { question } of questionsIn(await app.vault.cachedRead(file).catch(() => ''), app.metadataCache.getFileCache(file))) this.known.add(wordsOfQuestion(question));
    const dayOf = dayIn(app, sittingsFolder);
    return app.vault.getMarkdownFiles().filter((f) => isSitting(f, sittingsFolder) && dayOf(f) < today && !isTemplate(app, f.path) && !isCopyName(f.basename));
  }

  private look(file: TFile, questions: { question: string; block: string }[], { refused }: OwnRules): void {
    const mine: FoundQuestion[] = [];
    for (const { question, block } of questions) {
      const key = wordsOfQuestion(question);
      const id = virtualId(key);
      if (this.known.has(key) || refused.has(id)) continue;
      this.known.add(key);
      const found = { key, id, question, file, about: aroundOf(block, question) };
      if (isOfMyself(question)) mine.push(found);
      else this.later[1].push(found);
    }
    const first = this.pick(mine);
    if (first) this.rows.push(first);
    this.later[0].push(...mine);
  }
}
