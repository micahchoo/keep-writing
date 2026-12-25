// The list of the questions left open: three at a time, the newest first, and a search through all of them. It does
// not say how many there are. Somebody with four hundred knows that there are many, and came to write under one.
//
// A row that is on the screen stays where it is until the list closes, also when its question is answered meanwhile on
// another device: a finger may be on its way to the row below. It then says what became of it.

import { TFile } from 'obsidian';
import type { App, EventRef } from 'obsidian';
import { sayDay } from './day-words';
import { dayStamp } from './interview';
import { LeftOpen } from './left-open';
import type { Became, Folders, LeftAsk } from './left-open';
import { QuestionList } from './question-list';
import type { Label, Row } from './question-list';

export interface LeftOpenActs {
  /** Go to where the answer is written. The list is closed by then. */
  answer(ask: LeftAsk): void;
  /** Why this question cannot be answered now, or null. Asked while the list still stands. */
  refuses(ask: LeftAsk): Promise<string | null>;
  letGo(ask: LeftAsk): Promise<void>;
  putBack(ask: LeftAsk): Promise<void>;
  draw(): void;
}

const BECAME: Record<Exclude<Became, 'open'>, string> = {
  written: 'Answered now',
  'let go': 'Let go',
  'answered elsewhere': 'Answered in another note',
  gone: 'Not in the note now',
};

type AskRow = Row<LeftAsk, Became>;

export class LeftOpenModal extends QuestionList<LeftAsk, Became> {
  protected readonly source: LeftOpen;
  private readonly refs: [{ offref(ref: EventRef): void }, EventRef][] = [];

  constructor(app: App, private readonly folders: Folders, private readonly acts: LeftOpenActs) {
    super(app, {
      cls: 'kw-left-open',
      title: 'Questions you left open',
      lead: 'Nothing is written under them yet. The newest come first.',
      search: 'Search the questions you left open',
      none: 'You left no question open.',
      noneHere: 'No open question has these words.',
    }, 'open', () => { acts.draw(); });
    this.source = new LeftOpen(app, folders, () => { this.draw(); });
  }

  override onOpen(): void {
    this.watch();
    super.onOpen();
  }

  override onClose(): void {
    for (const [from, ref] of this.refs) from.offref(ref);
    super.onClose();
  }

  private watch(): void {
    const { vault, metadataCache, workspace } = this.app;
    const changed = (file: unknown): void => { if (file instanceof TFile) this.source.noteChanged(file); };
    this.refs.push(
      [vault, vault.on('modify', changed)],
      [vault, vault.on('create', (file) => { this.source.notesMoved([file.path]); })],
      [vault, vault.on('delete', (file) => { this.source.notesMoved([file.path]); })],
      [vault, vault.on('rename', (file, from) => { this.source.notesMoved([file.path, from]); })],
      [metadataCache, metadataCache.on('changed', changed)],
      [workspace, workspace.on('editor-change', (_, info) => { changed(info.file); })],
    );
  }

  protected override noteOf({ item: ask, is }: AskRow): string {
    if (is !== 'open') return `${BECAME[is]} · ${this.nameOf(ask.file)}`;
    return [this.nameOf(ask.file), ask.about && `on “${ask.about}”`, ask.again && 'you answered it before', ask.due && ask.due > dayStamp(new Date()) && `comes back on ${sayDay(ask.due)}`].filter(Boolean).join(' · ');
  }

  protected override labelsOf({ is }: AskRow): Label[] {
    return [{ text: is === 'let go' ? 'Put it back' : 'Let it go', can: is === 'open' || is === 'let go' }];
  }

  protected override canTake({ is }: AskRow): boolean {
    return is === 'open';
  }

  protected override refuses(ask: LeftAsk): Promise<string | null> {
    return this.acts.refuses(ask);
  }

  protected override take(ask: LeftAsk): void {
    this.acts.answer(ask);
  }

  protected override async act({ item: ask, is }: AskRow): Promise<{ is: Became; said: string }> {
    if (is === 'let go') {
      await this.acts.putBack(ask);
      return { is: 'open', said: 'The question is open again.' };
    }
    await this.acts.letGo(ask);
    return { is: 'let go', said: 'The question is let go. It stays in the note.' };
  }

  protected override looked(ask: LeftAsk): void {
    this.source.noteChanged(ask.file);
  }

  /** The name of a day; with its folders when the name alone is no date, as in 2026/03/05. */
  private nameOf(file: TFile): string {
    return /\d{4}|\D{4}/.test(file.basename) ? file.basename : file.path.slice(this.folders.sittingsFolder.length + 1, -3);
  }

  protected override follow(row: AskRow): void {
    if (row.isBusy) return;
    const is = this.source.became(row.item);
    const ask = this.source.rows.find((a) => a.key === row.item.key) ?? row.item;
    if (is === row.is && ask.file === row.item.file && ask.about === row.item.about && ask.sourceRef === row.item.sourceRef && ask.due === row.item.due) {
      // The name of a note is read off the note, and can have changed under it.
      if (is !== 'open' || row.note.getText().startsWith(this.nameOf(ask.file))) return;
    }
    if (is !== row.is) row.changedAt = Date.now();
    row.is = is;
    row.item = ask;
    this.write(row);
  }
}
