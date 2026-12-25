// The Interview: everything the vault does to its owner, as operations over
// the vault and the model. See CONTEXT.md — Interview, Sitting, Draw, Ask,
// Revisit, Follow-up.
//
// Named for what CONTEXT.md calls it ("An Obsidian vault that interviews its
// owner"), not "session": the canon's Sitting entry rules that word out.
//
// It holds no state. It did until 2026-09-17, because two panes had to be
// able to redraw the same offer at any moment: what was drawn, what bonsai
// composed from it, what had been skipped, which reply was still wanted. Every
// one of those fields existed to be RENDERED. Offers are modals now
// (modals.ts) — one is open, or none is — so each one lives in the modal that
// shows it and dies with it. What is left here is what touches the vault.
//
// This was private state inside the Ask pane until 2026-09-16, which meant the
// interview had no interface but the DOM and no test could reach any of it.
// Every defect found to that date lived here, in how the pure functions were
// called rather than in the functions. That is why the seam stays even though
// the state is gone: a command reads the editor and hands over what it found;
// it decides nothing.

import type { App, TFile } from 'obsidian';
import { normalizePath } from 'obsidian';
import { answerText, askAt, askWithId, idStands, asksIn, asksOf, findAnswer, insertAsk, headingReason, insertFirstAsk, keptId, markAnswered, parseAsks, pickAnswer, questionsAbout, sameAsks, standingAsks } from './asks';
import type { Ask, AskOptions, FindLine, Marked, PickedAnswer, StandingAsk } from './asks';
import { CUSTOM_BANK, NO_REGISTER, originLine, bankJar, bankNotes, drawMany, isCustomBank, isLinkable, loadBank, parseBankLine, parseDue, pickBankQuestion, questionAt, questionsInText, saysBank, withLine } from './bank';
import type { BankQuestion, Drawn, JarCounts } from './bank';
import { ensureCustomBank } from './bank-authoring';
import { bankKey, bankWeight } from './bank-mix';
import { wordsOfQuestion } from './own-question';
import { placeOfQuestion } from './own-questions';
import type { FoundQuestion, OwnRules } from './own-questions';
import { acrossDays, lineOf, questionsHere } from './across-days';
import type { AcrossDays, ThreadEntry, Waits } from './across-days';
import { answersBefore, foldsOf, isQuestion } from './answers-before';
import type { Pointed, Question } from './answers-before';
import { answeredBy, saysItAnswers } from './links';
import { NOTE_CHANGED, addressSource } from './blocks';
import { runClosing } from './closing';
import { dayIn } from './daily';
import { sayDay } from './day-words';
import { dueOn } from './due';
import type { DueAsk, DueNow } from './due';
import { letGo, putBack, setDay, stillOpen } from './left-open';
import type { LeftAsk } from './left-open';
import { staysWritten, textNow } from './note-write';
import { quotedIn } from './quoted-links';
import { CRAFT_LENS, FOLLOW_UP_LENS, INVITATION_LENS, STANCE, lensText } from './lens';
import { graduate } from './graduation';
import type { StoppedGraduation } from './stopped-graduation';
import type { Graduated, PieceChoice } from './graduation';
import type { Composed, Model, RevisitCandidate, SectionText } from './model';
import { paragraphAt } from './paragraphs';
import type { Paragraph } from './paragraphs';
import { closePlace, excerptOf, isRested, leavePlace, waitingPlace } from './place';
import type { Found } from './place';
import { oneByOne } from './one-by-one';
import { holdsPassage } from './read-again';
import type { OldText } from './read-again';
import { Refused, refusalLine } from './refusal';
import { keyOfRef, parseRef, refOf, resolveRef, virtualId } from './refs';
import type { Ref } from './refs';
import { selectionParagraph } from './selection';
import type { KeepWritingSettings } from './settings';
import { ME_BASENAME, isSitting, readTarget } from './target';
import { PieceChanged, graduatesOf, nameOf, planTakeBack, takeBack } from './take-back';
import type { Graduate, TakeBackDone, TakeBackPlan } from './take-back';
import { earlierInThread, threadSections, threadsOf } from './threads';
import type { Thread } from './threads';

/** What the Interview reads the vault and the model through. The plugin is one. */
export interface InterviewHost {
  app: App;
  settings: KeepWritingSettings;
  model: Model;
  /** Keeps note of a graduation that is under way, for a start after a crash. */
  stopped?: StoppedGraduation;
}

/**
 * What an Interview cannot do itself. The plugin is one adapter
 * (main.ts); a test is the other, and records the calls. Two adapters, so the
 * seam is a real one.
 */
export interface InterviewSurface {
  /**
   * Put the cursor where `find` says, in the text the editor holds once it has
   * caught up with the note. False when the owner is not looking at that note,
   * so the caller can say where the Ask landed instead.
   */
  placeCursor(file: TFile, find: FindLine): boolean | Promise<boolean>;
  /** Say one line to the owner. */
  notice(message: string): void;
  /**
   * Save what the owner has typed in this note, and wait until Obsidian has
   * read it back. It saves about two seconds after the last keystroke, and an
   * answer is often finished sooner than that.
   */
  settle(file: TFile): Promise<void>;
  /** Show `to` in place of `from`, in every pane that shows `from`, and save what was typed there. */
  leave(from: TFile, to: TFile): Promise<void>;
}

/** What a draw found, and what the jars held while it looked. */
export interface Drawing {
  drawn: Drawn[];
  /** A question that waited for this day, or for one before it. */
  back: DueAsk | null;
  jars: JarCounts;
  /** The Target's name when the day is spent on one thing; null while roaming. */
  target: string | null;
  /**
   * The place that waits. When its paragraph can be asked about it is also the
   * first of `drawn`; when not (it is gone, or it is an open question), this is
   * all there is of it.
   */
  place: Found | null;
}

/**
 * How the owner came by a paragraph, which decides everything about what is
 * asked of it.
 *
 * `pointed` — they highlighted it, so they went there on purpose and they want
 * to talk about THAT. The interviewer composes.
 *
 * `picked` — the draw handed it over, so they did not choose it and 99% of
 * what the draw can reach is years old. The Invitation composes: the paragraph
 * is a seed and the question aims at their present.
 *
 * Either way the paragraph is pasted under the Ask (`acceptFrom`).
 */
export type Reach = 'pointed' | 'picked';

/**
 * Everything a reach decides, in one row per reach: which Lens frames the
 * composer (the owner's setting, or the shipped one) and which composer.
 * Whether the paragraph was embedded was a third column until 2026-09-29. Three ternaries decided
 * these separately until 2026-09-21, and a third reach would have fallen into
 * the `picked` arm of each without a word.
 */
/** Who asks: the owner's Stance, or the shipped one. */
function stanceOf(settings: KeepWritingSettings): string {
  return lensText(settings.stance, STANCE);
}

const REACHES: Record<Reach, {
  lens: (settings: KeepWritingSettings) => string;
  composer: 'revisit' | 'invitation';
}> = {
  pointed: { lens: (s) => lensText(s.craftLens, CRAFT_LENS), composer: 'revisit' },
  picked: { lens: (s) => lensText(s.invitationLens, INVITATION_LENS), composer: 'invitation' },
};

/** The questions bonsai composed from a paragraph. */
export interface RevisitOffer {
  candidates: RevisitCandidate[];
  /** Why nothing was composed, when the reason was the call and not the model. */
  error: string | null;
}

/** Where the owner is: the note, the text in its editor, and the cursor's line in that text. Read at the press. */
export interface Picked {
  file: TFile;
  line: number;
  document: string;
}

/**
 * An answer that is kept, for whoever comes back to it later: minutes later, from another note. It is known by its block
 * id and its Ask, never by a line. The note is looked up by where `file` is now, so a rename does not lose it.
 */
export interface KeptAnswer {
  file: TFile;
  id: string;
  question: string;
  sourceRef: string;
}

/** The Follow-ups bonsai composed, best first, and the words it read. */
export interface FollowUps extends Composed<string> {
  /** The answer as it was sent. By the time questions come the owner can have written on. */
  read: string;
}

/** A question that is to be answered again, as it was read at the press. */
export interface Again extends Question {
  /** The words it was asked about, when it came from the owner's own. Without them it can say nothing: "who told you that?" */
  about: string;
  /** The note those words are copied from, or null. */
  aboutIn: TFile | null;
  pointed: Pointed;
}

/** What became of the words that questions were made from. Questions about words that are gone cannot be asked. */
export type Standing = 'same' | 'changed' | 'gone';

/** What is read when nothing is sent: the model is off, or the owner stopped. */
const NOTHING: Composed<never> = { questions: [], error: null };

const flat = (text: string): string => text.replace(/\r/g, '');

/** The one fixed Revisit form, for when the model is off or offers nothing. A paragraph is never a dead end. */
/**
 * What graduating a Sitting starts from: the note as read, its threads, and
 * the folders a Piece may go to. The modal holds this until the owner picks or
 * presses Escape; `graduate` refuses if the note no longer reads as `snapshot`.
 */
export interface Graduation {
  snapshot: string;
  threads: Thread[];
  folders: string[];
}

/** Another device can write the note while an answer is being kept. Each try finds the answer again. */
const KEEP_ATTEMPTS = 4;
const KEEP_PAUSE_MS = 150;
/** After this no new try starts: someone who has finished is waiting to read that it is kept. */
const KEEP_WITHIN_MS = 1500;

/**
 * Pure: whether the note on disk holds both the answer's id and its link. An
 * outside write in the same instant can put back an older note without them,
 * and nobody is told; "kept" is said only of what is there.
 */
function isLinked(content: string, picked: PickedAnswer, ref: Ref, source: Ref): boolean {
  const ask = findAnswer(parseAsks(content, () => true), picked);
  if (!ask || keptId(ask) !== ref.blockId) return false;
  return saysItAnswers(content, source);
}

/** A message is read at a glance: this much of a place's words is enough to know it by. */
const SAID = 60;

const EARLIER = ' What you wrote for earlier places is still in the properties of this note.';

/** Pure: said of an answer that is not where it was. It cannot be known which of the three it was. */
export const goneLine = (file: TFile): string => `The answer is not in ${file.basename} now: it was moved, deleted, or lost its block id.`;

/** Said when an answer is kept whose question was asked again: now is the time to look. */
const BESIDE = ' What you wrote before is folded in the question.';

/** Pure: the Ask a line belongs to, with what stands under smaller headings in its answer. */
const answeredAt = (document: string, line: number): StandingAsk | null =>
  standingAsks(document).find((a) => a.callout.start <= line && line < a.answer.end) ?? null;

const NO_PIECE_FOLDER = 'Add a folder for your writing in settings first. A Piece goes into one of them.';
const NO_THREAD = 'Nothing here is answered yet, so there is no thread to graduate.';

const TEXT_CHANGED = 'This text was changed or deleted meanwhile, so nothing was asked. Take another one.';

/** Asked about an old text when its reader has no question of their own. */
export const STRANGER_QUESTION = 'what do you want to say to the person who wrote this?';

/** What setting a day does, and what ends it. */
const comesBack = (day: string): string => `It comes back on ${sayDay(day)}, or with a later daily note, if nothing is written under it by then.`;

/** A new daily note does not wait longer for the reading of the old ones. The draw still has what was not found by then. */
const SEED_WAIT_MS = 500;

/** Whoever is at a new note (written-in.ts). */
export interface Writing {
  /** Whether they have begun to write in it. */
  readonly is: boolean;
  /** Until the note is in its pane. */
  opened: () => Promise<void>;
  /** A moment later: whether another program can still be filling it. */
  passes: () => Promise<boolean>;
}
const NOBODY: Writing = { is: false, opened: () => Promise.resolve(), passes: () => Promise.resolve(false) };

export const REVISIT_FALLBACK = 'what would you write under this now?';

/**
 * How many sources a draw puts in front of the owner at once. More than one so
 * that Escape is the refusal and no set of refused sources has to be kept; few
 * enough to read at a glance. Eight for one day, 2026-09-17, and eight is a
 * wall of text: the owner is choosing, not shopping.
 */
export const DRAW_COUNT = 3;

/** A Bank question as Ask my own shows it, with the note that answered it or null. */
export interface Shelved {
  question: BankQuestion;
  answeredIn: string | null;
}

/** Pure: the rows whose question holds every word of the query, in any order and any case. */
export function matchShelf(shelf: Shelved[], query: string): Shelved[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return shelf.filter((s) => {
    const text = s.question.text.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

export class Interview {
  constructor(
    private host: InterviewHost,
    private surface: InterviewSurface,
  ) {}

  private get app(): App {
    return this.host.app;
  }

  /**
   * The Sitting an Ask will land in: the note the owner is on when it is one,
   * today's otherwise, made from the template if today has none.
   */
  async sitting(active: TFile | null): Promise<TFile> {
    const folder = this.host.settings.sittingsFolder;
    if (isSitting(active, folder)) return active;
    return todaysSitting(this.app, folder);
  }

  // -------------------------------------------------------------------------
  // The draw

  /**
   * Several drawable sources at once, so the owner picks one and Escape
   * refuses the rest. The Sitting's own Asks never come back, and neither does
   * anything already answered.
   */
  async draw(sitting: TFile, count: number = DRAW_COUNT): Promise<Drawing> {
    const target = readTarget(this.app, sitting);
    const due = await this.due(sitting);
    const back = target ? null : due.back[0] ?? null;
    const ctx = await this.context(sitting, due.keys);
    // The pick-up takes the first of the `count` rows, never an extra one:
    // the owner is choosing, not shopping.
    const place = await this.offeredPlace(sitting);
    const at = place?.paragraph ?? null;
    const pickUp = at && !ctx.skipped.has(at.key) ? at : null;
    if (pickUp) ctx.skipped.add(pickUp.key);
    const { drawn, jars } = await drawMany(ctx, target, count - (pickUp ? 1 : 0) - (back ? 1 : 0));
    return {
      drawn: pickUp ? [{ source: pickUp, pickUp: true }, ...drawn] : drawn,
      jars,
      back,
      target: target?.basename ?? null,
      place: at && !pickUp ? null : place,
    };
  }

  // -------------------------------------------------------------------------
  // A question that comes back on its day (due.ts)

  /** A note made ahead takes nothing before its day has come. */
  private due(sitting: TFile): Promise<DueNow> {
    const [day = ''] = [dayIn(this.app, this.host.settings.sittingsFolder)(sitting), dayStamp(new Date())].sort();
    return dueOn(this.app, this.host.settings, day);
  }

  /** A question of an earlier note as it is asked in this one: with its day, the words it is about, and the answers from before. */
  private async asked(back: DueAsk, into: TFile): Promise<{ question: string; source: Ref; opts: AskOptions }> {
    const { sittingsFolder, bankFolder } = this.host.settings;
    const { question, sourceRef, file, due } = back;
    const ask = sameAsks(standingAsks(await textNow(this.app, file)), back).at(-1);
    const written = parseRef(sourceRef) ?? { path: sourceRef };
    const at = resolveRef(this.app, written, file.path);
    const source = at ? refOf(at.file, at.blockId) : written;
    const isBank = !!at?.file.path.startsWith(`${bankFolder}/`);
    const [about, aboutIn] = ask?.pasted ? [ask.pasted, file] : isBank || !at ? ['', file] : [(await paragraphAt(this.app, source, sittingsFolder))?.text ?? '', at.file];
    const folds = foldsOf(await answersBefore(this.app, this.host.settings, { question, source, key: keyOfRef(this.app, written, file.path) }, into));
    return { question, source, opts: { due, ...(about ? { paste: quotedIn(this.app, about, aboutIn, into) } : {}), folds } };
  }

  /** Ask it in this Sitting. The one that opens the note can be this very question: then that Ask is handed back, for the cursor to go there. */
  async askBack(sitting: TFile, back: DueAsk): Promise<Ask | null> {
    const { question, source, opts } = await this.asked(back, sitting);
    const same = { question, source, key: keyOfRef(this.app, source, sitting.path) };
    const here = standingAsks(await textNow(this.app, sitting)).filter((a) => isQuestion(this.app, a, sitting, same, this.host.settings.bankFolder)).at(-1);
    if (here) return here;
    await this.ask(sitting, question, source, opts);
    return null;
  }

  /** The open question that the line is on, or under, to be given a day. It refuses by throwing, in one line the owner reads. */
  openAt({ file, line, document }: Picked): LeftAsk {
    if (!isSitting(file, this.host.settings.sittingsFolder)) throw new Refused('Open the daily note that holds the question first.');
    const ask = standingAsks(document).find((a) => a.callout.start <= line && line < a.answer.end);
    if (!ask) throw new Refused('Put the cursor on a question, then try again.');
    const same = sameAsks(standingAsks(document), ask);
    const nth = { at: same.findIndex((a) => a.callout.start === ask.callout.start), of: same.length };
    const left: LeftAsk = { key: '', question: ask.question, sourceRef: ask.sourceRef, file, about: '', nth, ...(ask.due ? { due: ask.due } : {}) };
    stillOpen(document, left);
    return left;
  }

  /** Whether there is one. Writes nothing. */
  hasOpenAt(picked: Picked): boolean {
    try {
      return !!this.openAt(picked);
    } catch {
      return false;
    }
  }

  /** The owner wants it on another day. It stays where it is, and can be answered there before. Null: on no day. */
  async setDay(ask: LeftAsk, day: string | null): Promise<void> {
    await setDay(this.app, this.standing(ask), day);
    // What is said is read back: another note can hold the same question.
    const [now] = sameAsks((await dueOn(this.app, this.host.settings, dayStamp(new Date()))).all, ask);
    if (day === null) this.surface.notice(now ? `The day is gone from this question. The same question in ${now.file.basename} still has one.` : 'This question does not come back by itself now.');
    else if (!now) this.surface.notice(`The day is in the note, but the question does not come back: it was answered or asked again after ${ask.file.basename}.`);
    else this.surface.notice(now.due === day ? comesBack(day) : `The day is in the note. The same question in ${now.file.basename} has a day too, and that one counts. ${comesBack(now.due)}`);
  }

  // -------------------------------------------------------------------------
  // The Place (CONTEXT.md — Place)

  /**
   * Leave a place to return to, at the line the owner is on, in their words or
   * with none. The note is saved first, so what was typed a moment ago is what
   * is returned to. The line of the result is said by the caller: a form that
   * holds the owner's words must not close on a refusal.
   */
  async leave(picked: Picked, words: string | null): Promise<{ left: boolean; said: string }> {
    try {
      await this.surface.settle(picked.file);
      const place = await leavePlace(this.app, picked.file, picked.document, picked.line, words);
      return { left: true, said: `Place left: “${excerptOf(place.words ?? place.excerpt, SAID)}” Your next sitting can start there.${place.earlier.length ? EARLIER : ''}` };
    } catch (e) {
      return { left: false, said: `No place was left. ${refusalLine(e)}` };
    }
  }

  /** The place that waits, whenever it was left, for an owner who asks for it. */
  waiting(sitting: TFile | null): Promise<Found | null> {
    return waitingPlace(this.app, sitting, this.host.settings.sittingsFolder);
  }

  /** The place to offer without being asked: one left in an earlier sitting, this day or another. */
  async offeredPlace(sitting: TFile): Promise<Found | null> {
    const found = await this.waiting(sitting);
    return found && isRested(found.place, new Date()) ? found : null;
  }

  /** The owner went back to the place: it is not offered again. */
  async take(found: Found): Promise<void> {
    try {
      await closePlace(this.app, found.place, 'taken');
    } catch (e) {
      this.surface.notice(`This place will be offered again. ${refusalLine(e)}`);
    }
  }

  /** The owner does not want the place any more. */
  async drop(found: Found): Promise<void> {
    try {
      await closePlace(this.app, found.place, 'dropped');
      this.surface.notice(found.place.old || !found.place.words ? 'Place dropped.' : `Place dropped. Your words are still in the properties of ${found.place.holder.basename}.`);
    } catch (e) {
      this.surface.notice(`The place was not dropped. ${refusalLine(e)}`);
    }
  }

  /**
   * A Sitting is born with one Bank question in it. Returns whether it wrote.
   *
   * The blank page is the failure mode — not stalling mid-answer, and not
   * forgetting to show up. This is the answer to it, so it has to hold in the
   * worst case: **no model call on this path, ever.** A Bank question is
   * another person's words, already written, and placing one cannot fail
   * because bonsai is off, or slow, or gone.
   *
   * It writes nothing into a Sitting whose `## Asked` section already holds
   * one, so running it on the same note twice is one question, and a note the
   * owner has been working in is never touched. The Closing move the template
   * carries in under its own heading does not count as written-in: that is
   * what `insertFirstAsk` asks `asksInSection` rather than `parseAsks`.
   *
   * And nothing goes in once somebody has begun to write: the page is not blank then. A question that waited for this day
   * is a row of the draw, and comes with the next note.
   */
  async seed(sitting: TFile, written: Writing = NOBODY): Promise<boolean> {
    // Obsidian is still filling the pane, and drops what is typed until it is done: each step here made that longer.
    await written.opened();
    const target = readTarget(this.app, sitting);
    // One that waited for this day comes first: one a day, so that nothing piles up while nobody was here.
    const due = await Promise.race([this.due(sitting).catch(() => null), new Promise<null>((resolve) => { window.setTimeout(() => { resolve(null); }, SEED_WAIT_MS); })]);
    const [back] = target ? [] : due?.back ?? [];
    if (back) {
      const { question, source, opts } = await this.asked(back, sitting);
      return this.askFirst(sitting, written, [question, source, opts], `The question in ${sitting.basename} is one you wanted back.`);
    }
    const ctx = await this.context(sitting, due?.keys);
    const question = pickBankQuestion(await bankJar(ctx, target), ctx.bankFolder, ctx.bankWeights);
    if (!question) return false;
    const day = question.due ? parseDue(question.due, new Date()) : null;
    return this.askFirst(sitting, written, [question.text, question.ref, { ...(await this.fromOldNote(question, sitting)), ...(day ? { due: day } : {}) }]);
  }

  /**
   * Put the first question in. A program that fills a new note a moment after it was made (Templater waits 300 ms) writes
   * the whole note, and the question was gone: then it is put in once more. A note that reads as it did before the question
   * was undone by a hand, and is left.
   */
  private async askFirst(sitting: TFile, written: Writing, [question, source, opts]: [string, Ref, AskOptions], said?: string): Promise<boolean> {
    const before = await textNow(this.app, sitting);
    const put = (): Promise<boolean> => insertFirstAsk(this.app, sitting, question, source, opts, () => written.is);
    if (!(await put())) return false;
    if (said) this.surface.notice(said);
    while (await written.passes()) {
      const now = await textNow(this.app, sitting);
      if (written.is || now === before) break;
      if (parseAsks(now).some((a) => a.question === question)) continue;
      await put();
      break;
    }
    return true;
  }

  /** What the Draw reads the vault through, with this Sitting's Asks already placed. */
  private async context(sitting: TFile, waiting: Iterable<string> = []) {
    const { sittingsFolder, bankFolder, writingFolders, bankWeights } = this.host.settings;
    const placed = new Set<string>(waiting);
    for (const a of await asksOf(this.app, sitting)) {
      const ref = parseRef(a.sourceRef);
      const key = ref && keyOfRef(this.app, ref, sitting.path);
      if (key) placed.add(key);
    }
    return { app: this.app, bankFolder, sittingsFolder, writingFolders, bankWeights, bankShare: this.host.settings.bankShare, skipped: placed, sitting };
  }

  // -------------------------------------------------------------------------
  // Ask my own: the Bank jar picked by hand (CONTEXT.md — Ask my own)

  /**
   * Every Bank question the owner may pick by hand: every bank, whatever its
   * weight and whatever the Target, because the owner is choosing and not the
   * draw. Answered ones stay, marked with where — picking by hand can mean
   * "ask me this again". What this Sitting already asks, and a Closing move,
   * are left out for the reason the draw leaves them out: they are here.
   */
  async shelf(sitting: TFile): Promise<Shelved[]> {
    const { bankFolder } = this.host.settings;
    const placed = (await this.context(sitting)).skipped;
    const by = answeredBy(this.app);
    const open: Shelved[] = [];
    const done: Shelved[] = [];
    const notes = bankNotes(this.app, bankFolder).sort((a, b) => a.path.localeCompare(b.path));
    for (const file of notes) {
      for (const question of await loadBank(this.app, file, bankFolder)) {
        if (question.role !== null || placed.has(question.key)) continue;
        const answeredIn = by.get(question.key) ?? null;
        (answeredIn ? done : open).push({ question, answeredIn });
      }
    }
    return [...open, ...done];
  }

  /** Place a question picked off the shelf, with its due when it carries one. */
  async askShelved(sitting: TFile, question: BankQuestion): Promise<void> {
    const from = await this.fromOldNote(question, sitting);
    const due = question.due ? parseDue(question.due, new Date()) : null;
    await this.ask(sitting, question.text, question.ref, { ...from, ...(due ? { due } : {}), folds: await this.foldsFor(sitting, question) });
  }

  /** The answers from before to a question of a bank, as its callout carries them. */
  private async foldsFor(sitting: TFile, { text, ref, key }: Pick<BankQuestion, 'text' | 'ref' | 'key'>): Promise<string[]> {
    return foldsOf(await answersBefore(this.app, this.host.settings, { question: text, source: ref, key }, sitting));
  }

  /**
   * The owner's own question: appended to the Custom bank as one plain line,
   * then asked. The words are the owner's, typed and confirmed; the one change
   * is to one line, since a Bank question is one list item. Words the Custom
   * bank already holds are asked and not written twice.
   *
   * This is the one place the plugin writes words into a Bank note, and only
   * because the owner pressed New question (keep-writing-sole-authorship.md).
   * A note at the Custom path that is not a bank is the owner's, and refused.
   */
  async askOwn(sitting: TFile, typed: string, day: string | null = null): Promise<void> {
    const line = typed.replace(/\s+/g, ' ').trim().replace(/^(?:[-*+]|\d+[.)])\s+/, '');
    const parts = parseBankLine(line);
    if (!parts.text) {
      this.surface.notice('Type a question first.');
      return;
    }
    const file = await this.customBank().catch((e: unknown) => {
      if (!(e instanceof Refused)) throw e;
      this.surface.notice(e.message);
    });
    if (!file) return;
    // loadBank's address for this line: the id typed at its end, or else the
    // Virtual id of its words.
    const ref = refOf(file, /\s\^([A-Za-z0-9-]+)\s*$/.exec(line)?.[1] ?? virtualId(parts.text));
    const held = await this.heldIn(file, ref.blockId);
    const from = held ? await this.fromOldNote(held, sitting) : {};
    if (!held) await this.app.vault.process(file, (data) => `${data}${data === '' || data.endsWith('\n') ? '' : '\n'}- ${line}\n`);
    const due = parts.due ? parseDue(parts.due, new Date()) : null;
    const folds = held ? await this.foldsFor(sitting, { text: parts.text, ref, key: `${file.path}#^${ref.blockId ?? ''}` }) : [];
    if (day !== null) {
      // For another day: the cursor stays where the owner writes.
      await this.surface.settle(sitting);
      await insertAsk(this.app, sitting, parts.text, ref, { ...from, due: day, folds });
      this.surface.notice(`Your question is in ${sitting.basename}. ${comesBack(day)}`);
      return;
    }
    await this.ask(sitting, parts.text, ref, { ...from, ...(due ? { due } : {}), folds });
  }

  /** Write a drawn Bank question as an Ask, and put the cursor under it. */
  async accept(sitting: TFile, drawn: Drawn): Promise<void> {
    if (drawn.source.kind !== 'question') return;
    const from = await this.fromOldNote(drawn.source, sitting);
    await this.ask(sitting, drawn.source.text, drawn.source.ref, { ...from, ...(drawn.due ? { due: drawn.due } : {}) });
  }

  // -------------------------------------------------------------------------
  // Questions from old daily notes (own-questions.ts)

  /** What says which questions of the old notes are offered, read anew for each list. */
  async ownQuestionRules(): Promise<OwnRules> {
    const { bankFolder, sittingsFolder, refusedQuestions } = this.host.settings;
    const held = new Set<string>();
    for (const file of bankNotes(this.app, bankFolder)) for (const q of await loadBank(this.app, file, bankFolder)) held.add(wordsOfQuestion(q.text));
    // Those that Obsidian has not read yet, and the one that was perhaps written in a moment ago.
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (!file.path.startsWith(`${bankFolder}/`) || (this.app.metadataCache.getFileCache(file) && !isCustomBank(file.path, bankFolder))) continue;
      const text = await this.app.vault.cachedRead(file);
      if (saysBank(text)) for (const q of questionsInText(text, file)) held.add(wordsOfQuestion(q.text));
    }
    return { sittingsFolder, today: dayStamp(new Date()), held, refused: new Set(refusedQuestions) };
  }

  /** Why this question cannot be taken, or null. The note can have changed since the list was read. */
  async refusesQuestion({ file, question }: FoundQuestion): Promise<string | null> {
    const now = this.now(file);
    return now && (await placeOfQuestion(this.app, now, question)) !== null ? null : `This question is not in ${file.basename} any more. Nothing was changed.`;
  }

  /** Put a question from an old note into the bank of own questions, where a draw finds it. The old note is not changed. */
  async keepQuestion(found: FoundQuestion): Promise<{ paused: boolean }> {
    await this.holdQuestion(found);
    const { bankFolder, bankWeights } = this.host.settings;
    return { paused: bankWeight(bankKey(`${bankFolder}/${CUSTOM_BANK}.md`, bankFolder), bankWeights) <= 0 };
  }

  /** Take that line out again. One that somebody changed since is theirs. */
  async unkeepQuestion({ question }: FoundQuestion): Promise<void> {
    const bank = this.app.vault.getFileByPath(normalizePath(`${this.host.settings.bankFolder}/${CUSTOM_BANK}.md`));
    // The link in it is Obsidian's to change: the old note can have another name by now.
    const isLine = (line: string): boolean => line.trimEnd() === originLine(question, parseBankLine(line).origin ?? '');
    let gone = false;
    if (bank) {
      await this.app.vault.process(bank, (text) => {
        const lines = text.split('\n');
        const at = lines.findLastIndex(isLine);
        gone = at >= 0;
        return gone ? lines.filter((_, i) => i !== at).join('\n') : text;
      });
    }
    if (!gone) throw new Refused(`The line in ${this.host.settings.bankFolder}/${CUSTOM_BANK} was changed, so it stays. Delete it there if you do not want it.`);
  }

  /** Keep it, and ask it now. */
  async askQuestion(sitting: TFile, found: FoundQuestion): Promise<void> {
    await this.askShelved(sitting, await this.holdQuestion(found));
  }

  /** One after the other: two at once would each make the bank. */
  private holding: Promise<unknown> = Promise.resolve();

  /** The question as the bank has it, once it is there. */
  private async holdQuestion(found: FoundQuestion): Promise<BankQuestion> {
    const refused = await this.refusesQuestion(found);
    if (refused) throw new Refused(refused);
    const before = this.holding;
    const held = (async (): Promise<BankQuestion> => {
      await before;
      const file = await this.customBank();
      const path = refOf(this.now(found.file) ?? found.file).path;
      const ref = refOf(file, virtualId(found.question));
      const same = await this.heldIn(file, ref.blockId);
      if (same) return same;
      const line = originLine(found.question, path);
      let isFound = true;
      await this.app.vault.process(file, (data) => {
        const more = data.split('\n').includes(line) ? data : withLine(data, line);
        isFound = more !== null;
        return more ?? data;
      });
      if (!isFound) throw new Refused(`${file.path} ends in code, a formula or a comment that is not ended, so no draw would find the question there. End it, then try again.`);
      return { kind: 'question', ref, key: `${file.path}#^${ref.blockId ?? ''}`, text: found.question, register: NO_REGISTER, role: null, bankPath: file.path, origin: path };
    })();
    this.holding = held.catch(() => {});
    return held;
  }

  /** The question of the Custom bank at this address, by its text first: the index has old places for a moment after each change. */
  private async heldIn(file: TFile, blockId: string | undefined): Promise<BankQuestion | undefined> {
    const is = (q: BankQuestion): boolean => q.ref.blockId === blockId;
    return questionsInText(await this.app.vault.read(file), file).find(is) ?? (await loadBank(this.app, file, this.host.settings.bankFolder)).find(is);
  }

  /** The bank of own questions, made when there is none. A note at its path that is no bank is the owner's. */
  private async customBank(): Promise<TFile> {
    const { file, made } = await ensureCustomBank(this.app, this.host.settings.bankFolder, CUSTOM_BANK);
    // Its text says so. Obsidian’s index can be behind a note that was made a moment ago.
    if (!made && !saysBank(await this.app.vault.read(file))) throw new Refused(`${file.path} is not a question bank. Give it the property kind: bank, or rename it.`);
    return file;
  }

  /** What a question that came from an old note brings along: the words that stood around it, when they are there still, and a link to the note. */
  private async fromOldNote({ text, origin, bankPath }: Pick<BankQuestion, 'text' | 'origin' | 'bankPath'>, into: TFile): Promise<{ paste?: string }> {
    const from = origin === undefined ? null : this.app.metadataCache.getFirstLinkpathDest(origin, bankPath);
    if (!from) return {};
    const around = await placeOfQuestion(this.app, from, text).catch(() => null);
    const words = around === null || wordsOfQuestion(around) === wordsOfQuestion(text) ? [] : [quotedIn(this.app, around, from, into)];
    return { paste: [...words, isLinkable(refOf(from).path) ? `— [[${refOf(from).path}|${from.basename}]]` : `— ${from.basename}`].join('\n') };
  }

  // -------------------------------------------------------------------------
  // The Revisit

  /**
   * The words the owner selected, as a paragraph source. Null when the
   * selection cannot be one; the reason is said to them here, because it is
   * the only thing that happens.
   */
  selection(picked: { file: TFile; selected: string; line: number; document?: string }): Paragraph | null {
    try {
      return selectionParagraph(
        this.app,
        picked.file,
        picked.selected,
        picked.line,
        this.host.settings.sittingsFolder,
        picked.document,
      );
    } catch (e) {
      this.surface.notice(refusalLine(e));
      return null;
    }
  }

  /**
   * Ask bonsai for questions from a paragraph. `reach` picks the composer and
   * the Lens: pointed at, and it is interviewed with its framing; picked by the
   * draw, and it seeds an Invitation with no framing at all. A text that was
   * read on its page (read-again.ts) goes as it stood there, and nothing says
   * what the page left out. Without the model
   * the offer is empty, and the caller shows the fallback.
   */
  async offerFrom(paragraph: Paragraph, reach: Reach, signal?: AbortSignal): Promise<RevisitOffer> {
    const { model } = this.host;
    const { lens: lensOf, composer } = REACHES[reach];
    const lens = lensOf(this.host.settings);
    if (!model.available) return { candidates: [], error: null };
    const asked = await this.askedAbout(paragraph);
    if (signal?.aborted) return { candidates: [], error: null };
    const composed =
      composer === 'revisit'
        ? await model.composeRevisit(paragraph.page ?? paragraph.text, paragraph.page === undefined ? paragraph.framing : null, asked, { stance: stanceOf(this.host.settings), lens }, signal)
        : await model.composeInvitation(paragraph.text, asked, lens, signal);
    return { candidates: composed.questions, error: composed.error };
  }

  /**
   * Every question already put to the owner about this block, so a Revisit
   * cannot hand one of them back. A Sitting block is almost always the first
   * paragraph of an answer, so it carries at least the question it answers,
   * and any Follow-up composed from it since.
   *
   * Empty for a Piece, a Domain or a Learning paragraph. Those can carry an
   * Ask too, placed in some earlier Sitting, and finding it would mean
   * reading every Sitting on every draw. Not honest, but bounded: an
   * unanswered source is re-drawable by design, and the owner sees the
   * question before accepting it.
   */
  private async askedAbout(paragraph: Paragraph): Promise<string[]> {
    if (paragraph.origin !== 'sitting') return [];
    const asks = await asksOf(this.app, paragraph.file);
    return questionsAbout(asks, paragraph.line, (src) => {
      const ref = parseRef(src);
      return !!ref && keyOfRef(this.app, ref, paragraph.file.path) === paragraph.key;
    });
  }

  /**
   * Place the chosen question as an Ask, citing the paragraph it came from. A
   * candidate with `dueDays` sets the Ask's due date — nothing asks for one
   * today, and a Lens is prose the owner edits, so any Lens can start.
   *
   * The paragraph is cited by the id it carries, or by its virtual id; nothing
   * is written into it (blocks.ts#addressSource). Until 2026-09-29 one without
   * an id was given one here.
   *
   * The paragraph is PASTED under the from-line, whatever the reach and
   * whatever the id. A virtual id's link previews nothing and lands at the top
   * of the note, and one Ask reads like every other. Until 2026-09-29 a
   * `pointed` paragraph was embedded and a `picked` one was not shown at all,
   * to keep old prose from pulling the owner back; in use it left them unable
   * to see what they were asked about. The SOURCE is linked either way — that
   * is what stops it coming back. `from` is the place this paragraph was offered
   * as, when it was one: asked about, it has been returned to. False when it
   * refused, and nothing is written.
   */
  async acceptFrom(
    sitting: TFile,
    source: Paragraph,
    candidate: RevisitCandidate,
    from: Found | null = null,
  ): Promise<boolean> {
    const into = this.now(sitting);
    if (!into) {
      this.surface.notice(`${sitting.basename} is gone, so the question was not asked. Draw again in another daily note.`);
      return false;
    }
    let address: { ref: Ref; text: string };
    try {
      const file = this.now(source.file);
      if (!file) throw new Refused(`${source.file.basename} is gone, so the question was not asked.`);
      address = await this.addressed({ ...source, file });
    } catch (e) {
      this.surface.notice(refusalLine(e));
      return false;
    }
    const { ref, text } = address;
    const opts: AskOptions = { paste: quotedIn(this.app, text, source.file, into) };
    const due = candidate.dueDays !== undefined ? parseDue(`+${candidate.dueDays}d`, new Date()) : null;
    if (due) opts.due = due;
    await this.ask(into, candidate.question, ref, opts);
    if (from) await this.take(from);
    return true;
  }

  /** The link to a paragraph and the words to quote, as the note is now. Refuses when they are not in it any more. */
  private async addressed(source: Paragraph): Promise<{ ref: Ref; text: string }> {
    await this.surface.settle(source.file);
    const { ref, text } = await addressSource(this.app, source);
    if (source.passage === undefined) return { ref, text };
    if (!holdsPassage(await this.app.vault.cachedRead(source.file), source.passage)) throw new Refused(TEXT_CHANGED);
    return { ref, text: source.passage };
  }

  /** Whether a paragraph can still be asked about as it was offered. The words are its address, so changed is gone. */
  async paragraphStands(source: Paragraph): Promise<Standing> {
    const file = this.now(source.file);
    if (!file) return 'gone';
    try {
      await this.addressed({ ...source, file });
      return 'same';
    } catch (e) {
      if (e instanceof Refused) return 'gone';
      throw e;
    }
  }

  // -------------------------------------------------------------------------
  // Reading an old text again (read-again.ts)

  /** Why nobody can write about this text now, or null. */
  async refusesText({ paragraph }: OldText): Promise<string | null> {
    return (await this.paragraphStands(paragraph)) === 'same' ? null : TEXT_CHANGED;
  }

  /**
   * The owner read a text of their own as a stranger's, and writes about it: what they would ask whoever wrote it, or the
   * one fixed question, is asked in the Sitting with the text under it. False when it refused, and nothing is written.
   */
  writeAbout(sitting: TFile, { paragraph }: OldText, asked: string): Promise<boolean> {
    return this.acceptFrom(sitting, paragraph, { question: asked.replace(/\s+/g, ' ').trim() || STRANGER_QUESTION });
  }

  // -------------------------------------------------------------------------
  // Answering a question again (answers-before.ts)

  /** Whether the line is in an answer that can be answered again, or on its question. Writes nothing. */
  hasAnswerAt({ file, line, document }: Picked): boolean {
    return isSitting(file, this.host.settings.sittingsFolder) && !!answeredAt(document, line)?.firstParagraph;
  }

  /**
   * The question of the answer the owner is in, to be asked again in another note. It is read here, before that note opens.
   * It refuses by throwing, in one line the owner reads.
   */
  async againFrom({ file, line, document }: Picked): Promise<Again> {
    const { sittingsFolder, bankFolder } = this.host.settings;
    if (!isSitting(file, sittingsFolder)) throw new Refused('Open the daily note that holds the answer first. A question of a bank is also in “Ask my own…”, wherever you answered it.');
    const ask = answeredAt(document, line);
    const written = ask && parseRef(ask.sourceRef);
    if (!written) throw new Refused('Put the cursor in an answer, or on its question, then try again.');
    if (!ask.firstParagraph) throw new Refused('Nothing is written under this question yet. Write your first answer there.');
    const at = resolveRef(this.app, written, file.path);
    const source = at ? refOf(at.file, at.blockId) : written;
    const isBank = !!at?.file.path.startsWith(`${bankFolder}/`);
    const about = ask.pasted || (isBank ? '' : (await paragraphAt(this.app, source, sittingsFolder))?.text ?? '');
    return { question: ask.question, source, key: keyOfRef(this.app, written, file.path), about, aboutIn: ask.pasted ? file : at?.file ?? null, pointed: { file, document } };
  }

  /** The same for a text that was read on its page: the answer it is a part of is looked for in the note as it is now. */
  async againFromText({ paragraph, question }: OldText): Promise<Again> {
    const file = this.now(paragraph.file);
    const document = file ? await this.app.vault.cachedRead(file) : '';
    const first = paragraph.text;
    let line = -1;
    for (let at = document.indexOf(first); at >= 0 && first; at = document.indexOf(first, at + 1)) {
      const here = document.slice(0, at).split('\n').length - 1;
      if (answeredAt(document, here)?.question === question) line = here;
    }
    if (!file || line < 0) throw new Refused(TEXT_CHANGED);
    return this.againFrom({ file, line, document });
  }

  /** Whether the line is on a question that this plugin put there, or in its answer. */
  hasQuestionAt({ file, line, document }: Picked): boolean {
    return isSitting(file, this.host.settings.sittingsFolder) && !!answeredAt(document, line);
  }

  /** The thread that the line is in, over all days (across-days.ts). Null when it is in none. Nothing is written. */
  acrossDays(at: Picked, isOver: () => boolean, waits?: Waits): Promise<AcrossDays | null> {
    return acrossDays(this.app, this.host.settings, at, isOver, waits);
  }

  /** The questions of a note that lead to a thread. */
  questionsHere(at: Picked, isOver: () => boolean, waits?: Waits): Promise<{ question: string; line: number }[]> {
    return questionsHere(this.app, this.host.settings, at, isOver, waits);
  }

  /** The same for an answer that was read in its thread: the note is looked at as it is now. The words can be in a piece. */
  async againFromEntry(entry: ThreadEntry): Promise<Again> {
    const file = entry.file && this.now(entry.file);
    const document = file ? await textNow(this.app, file) : '';
    const line = lineOf(document, entry);
    if (!file || line === null) throw new Refused(`This question is not in ${entry.name} any more, so nothing was asked.`);
    if (isSitting(file, this.host.settings.sittingsFolder)) return this.againFrom({ file, line, document });
    const { ref, key, pasted, daily } = entry.about;
    const isBank = !!key?.startsWith(`${this.host.settings.bankFolder}/`);
    const about = pasted || (isBank ? '' : (await paragraphAt(this.app, ref, this.host.settings.sittingsFolder))?.text ?? '');
    return { question: entry.question, source: ref, key, about, aboutIn: pasted ? daily : resolveRef(this.app, ref)?.file ?? null, pointed: { file, document } };
  }

  /**
   * Ask it again in this Sitting, with every answer from before folded in it. The notes that hold those are not written. A
   * Sitting that has the question already is not asked twice: that Ask is handed back, for the cursor to go there.
   */
  async answerAgain(sitting: TFile, again: Again): Promise<Ask | null> {
    const into = this.now(sitting);
    if (!into) throw new Refused(`${sitting.basename} is gone, so the question was not asked.`);
    const text = await textNow(this.app, into);
    const here = standingAsks(text).filter((a) => isQuestion(this.app, a, into, again, this.host.settings.bankFolder)).at(-1);
    if (here) return here;
    const folds = foldsOf(await answersBefore(this.app, this.host.settings, again, into, again.pointed));
    await this.ask(into, again.question, again.source, { ...(again.about ? { paste: again.aboutIn ? quotedIn(this.app, again.about, again.aboutIn, into) : again.about } : {}), folds });
    return null;
  }

  /** The note as the vault has it now: after a delete and a restore it is another object. */
  private now(file: TFile): TFile | null {
    return this.app.vault.getFileByPath(file.path);
  }

  // -------------------------------------------------------------------------
  // Answering

  /**
   * Finish for now: keep whichever Ask's answer the cursor sits in, say so,
   * and stop. No model call, on or off, now or later: a sitting can end here.
   * True when the answer is kept, by this press or an earlier one.
   */
  async finish(picked: Picked): Promise<boolean> {
    const kept = await this.keep(picked);
    if (kept?.already) this.surface.notice('This answer is already kept.');
    return kept !== null;
  }

  /** Whether the line is in an answer already kept, read from the text in the editor. Writes nothing. */
  keptAt(picked: Picked): boolean {
    const ask = askAt(asksIn(this.app, picked.file, picked.document), picked.line);
    return !!ask && keptId(ask) !== null;
  }

  /**
   * Keep an answer: its block id, its `answers` link, and the Closing move its
   * source calls for. Everything that finishing and following up share. The
   * caller reads the note and the line while the editor still holds the focus
   * and hands them over; which Ask that line is under, and every way this can
   * refuse, is decided here. The line is used once, on the text it was read
   * with; from there on the answer is known by its Ask and its words. Null
   * when it refused, in one line the owner reads.
   */
  private async keep(picked: Picked): Promise<{ ref: Ref; ask: Ask; already: boolean } | null> {
    const { file, line, document } = picked;
    const { sittingsFolder, bankFolder } = this.host.settings;
    if (!isSitting(file, sittingsFolder)) {
      this.surface.notice('Open the daily note that holds the answer first.');
      return null;
    }
    const pressed = pickAnswer(file.path, document, line);
    if (!pressed) {
      this.surface.notice(headingReason(document, line) ?? 'Put the cursor in an answer, or on its question, then try again.');
      return null;
    }
    const until = Date.now() + KEEP_WITHIN_MS;
    /** Marked by this press, though the note did not show it at once. */
    let wrote = false;
    for (let attempt = 1; attempt === 1 || (attempt <= KEEP_ATTEMPTS && Date.now() < until); attempt++) {
      if (attempt > 1) await new Promise((resolve) => { window.setTimeout(resolve, KEEP_PAUSE_MS); });
      await this.surface.settle(file);
      const ask = findAnswer(await asksOf(this.app, file), pressed);
      // Words were there at the press, so an empty answer here is an old note, not an empty answer.
      if (!ask || (pressed.text && !ask.firstParagraph)) continue;
      const heading = ask.firstParagraph ? null : headingReason(document, line);
      if (heading) {
        this.surface.notice(heading);
        return null;
      }
      const id = keptId(ask);
      const marked: Marked = id ? { kind: 'ok', ref: refOf(file, id) } : await markAnswered(this.app, file, ask);
      if (marked.kind === 'refused') {
        if (marked.reason === NOTE_CHANGED) continue;
        this.surface.notice(marked.reason);
        return null;
      }
      const source = parseRef(ask.sourceRef);
      wrote ||= !id;
      if (!id && source && !(await staysWritten(this.app, file, (text) => isLinked(text, pressed, marked.ref, source)))) continue;
      // A Closing move does something more (the Bookmark leaves a place);
      // an ordinary question does not. The source decides, never the file it
      // sits in. It runs before the owner is told the answer is kept, and once:
      // finishing an old answer again must not put its place before a newer one.
      if (wrote) this.surface.notice(`Answer kept, and linked to its question.${ask.again ? BESIDE : ''}${source ? await this.closing(file, source, marked.ref, bankFolder) : ''}`);
      return { ref: marked.ref, ask, already: !wrote };
    }
    this.surface.notice(NOTE_CHANGED);
    return null;
  }

  /** Run the Closing move an answer calls for, and say what came of it. An ordinary answer adds nothing. */
  private async closing(file: TFile, source: Ref, answer: Ref, bankFolder: string): Promise<string> {
    try {
      const { place } = await runClosing(this.app, file, source, answer, bankFolder);
      return place ? ` Your next sitting can start there.${place.earlier.length ? EARLIER : ''}` : '';
    } catch (e) {
      return ` No place was left to return to. ${refusalLine(e)}`;
    }
  }

  /**
   * Keep the answer the cursor sits in, for a Follow-up. The answer comes back,
   * and is what `followUps` asks about, at once or when it is its turn.
   *
   * **An answer already kept is not refused.** Nothing is written. That is how
   * the owner asks for another question about an answer: put the cursor in it
   * and run this again, today or next week. It refused with "This answer is
   * already linked." until 2026-09-17, which made the Follow-up reachable
   * exactly once.
   *
   * Null when nothing was kept. Every refusal is one line the owner reads.
   */
  async mark(picked: Picked): Promise<KeptAnswer | null> {
    const kept = await this.keep(picked);
    if (!kept?.ref.blockId) return null;
    return { file: picked.file, id: kept.ref.blockId, question: kept.ask.question, sourceRef: kept.ask.sourceRef };
  }

  /** Whether the line is in this very answer, read from the text in the editor. */
  isIn(answer: KeptAnswer, picked: Picked): boolean {
    if (picked.file.path !== answer.file.path) return false;
    const ask = askWithId(picked.document, answer.id, answer);
    return !!ask && ask.callout.start <= picked.line && picked.line < ask.answer.end;
  }

  /**
   * Follow-up questions bonsai composes from an answer, given the question it
   * answered and every other question this Sitting has already put. `offered`
   * is what the owner was shown before; it joins the asked set, so none of it
   * can come back.
   *
   * The note is read here and not by the caller, because this can run minutes
   * after the press. The answer is found by its id: its question is not enough,
   * since asked twice, the first answer was read for the second. It throws a
   * Refusal when the answer is not there any more, because "nothing to ask" is
   * what the model says and nobody asked it.
   */
  async followUps(answer: KeptAnswer, offered: string[], signal?: AbortSignal): Promise<FollowUps> {
    const { model } = this.host;
    if (!model.available) return { ...NOTHING, read: '' };
    const file = this.now(answer.file);
    const content = file ? await this.app.vault.cachedRead(file) : '';
    if (signal?.aborted) return { ...NOTHING, read: '' };
    const fresh = askWithId(content, answer.id, answer);
    const read = fresh ? answerText(content, fresh) : '';
    if (!file || !fresh || !read) throw new Refused(goneLine(answer.file));
    const target = readTarget(this.app, file)?.basename ?? ME_BASENAME;
    // Every other question this Sitting has already put. composeFollowUps
    // adds the one being answered itself.
    const alsoAsked = parseAsks(content).map((a) => a.question).filter((q) => q !== fresh.question);
    const isHere = (path: string) => this.app.metadataCache.getFirstLinkpathDest(path, file.path)?.path === file.path;
    const earlier = earlierInThread(content, isHere, fresh);
    const { settings } = this.host;
    const voice = { stance: stanceOf(settings), lens: lensText(settings.followUpLens, FOLLOW_UP_LENS) };
    return { ...(await model.composeFollowUps(fresh.question, read, earlier, [...alsoAsked, ...offered], target, voice, signal)), read };
  }

  /**
   * The answer as a question can link to it. One whose id was made plain text, by words typed behind it, gets an id again,
   * as when it is finished: the owner's pick needs one now. What stands in the words stays there.
   */
  private async citable(file: TFile, answer: KeptAnswer): Promise<Ref | null> {
    const content = await this.app.vault.cachedRead(file);
    const ask = askWithId(content, answer.id, answer);
    if (!ask || idStands(content, ask, answer.id)) return refOf(file, answer.id);
    const marked = await markAnswered(this.app, file, ask);
    if (marked.kind === 'ok') return marked.ref;
    this.surface.notice(`The question was not asked. ${marked.reason}`);
    return null;
  }

  /** What became of an answer since `read` was sent, by the text in its editor when it is open. */
  async answerStands(answer: KeptAnswer, read: string): Promise<Standing> {
    const file = this.now(answer.file);
    if (!file) return 'gone';
    const content = await textNow(this.app, file);
    const ask = askWithId(content, answer.id, answer);
    if (!ask) return 'gone';
    return flat(answerText(content, ask)) === flat(read) ? 'same' : 'changed';
  }

  /**
   * Write one of the offered Follow-ups as an Ask, cited to the answer it came
   * from. False when that answer is not there any more: a question that cites
   * nothing is not written.
   */
  async acceptFollowUp(answer: KeptAnswer, question: string): Promise<boolean> {
    const file = this.now(answer.file);
    if (file) await this.surface.settle(file);
    if (!file || (await this.answerStands(answer, '')) === 'gone') {
      this.surface.notice(`The question was not asked. ${goneLine(answer.file)}`);
      return false;
    }
    const ref = await this.citable(file, answer);
    if (!ref) return false;
    await this.ask(file, question, ref);
    return true;
  }

  // -------------------------------------------------------------------------
  // The questions left open (left-open.ts)

  /** Why this question is not to be answered now, by the text in its editor when it is open, or null when it is. */
  async refusesAnswer(ask: LeftAsk): Promise<string | null> {
    const file = this.now(ask.file);
    if (!file) return `${ask.file.basename} is gone, and the question with it.`;
    try {
      stillOpen(await textNow(this.app, file), ask);
      return null;
    } catch (e) {
      return refusalLine(e);
    }
  }

  /** The owner will not answer this one. It stays in its note, marked with the day. */
  letGo(ask: LeftAsk): Promise<void> {
    return letGo(this.app, this.standing(ask), dayStamp(new Date()));
  }

  /** They will, after all. */
  putBack(ask: LeftAsk): Promise<void> {
    return putBack(this.app, this.standing(ask));
  }

  /** A sync that deletes a note and writes it again makes another file of it, at the same path. */
  private standing(ask: LeftAsk): LeftAsk {
    return { ...ask, file: this.now(ask.file) ?? ask.file };
  }

  // -------------------------------------------------------------------------
  // Graduation

  /**
   * The threads of a Sitting that may become Pieces, and where they may go.
   * The Bookmark is read off the Bank by its Role and left out: its answer is
   * where to pick up, and belongs to no piece.
   */
  async graduation(sitting: TFile): Promise<Graduation> {
    const { sittingsFolder, bankFolder, writingFolders } = this.host.settings;
    const folders = writingFolders.filter((f) => f && f !== sittingsFolder);
    if (folders.length === 0) throw new Refused(NO_PIECE_FOLDER);
    await this.surface.settle(sitting);
    const snapshot = await this.app.vault.read(sitting);
    const bookmarks = new Set<string>();
    for (const ask of parseAsks(snapshot)) {
      const ref = parseRef(ask.sourceRef);
      if (ref && (await questionAt(this.app, ref, sitting.path, bankFolder))?.role === 'bookmark') bookmarks.add(ask.sourceRef);
    }
    const isHere = (path: string) => this.app.metadataCache.getFirstLinkpathDest(path, sitting.path)?.path === sitting.path;
    const threads = threadsOf(snapshot, isHere, (ref) => bookmarks.has(ref));
    if (threads.length === 0) throw new Refused(NO_THREAD);
    return { snapshot, threads, folders };
  }

  /** Up to three lines on what a thread is about, to name its Piece by. Shown, never written. */
  summarize(snapshot: string, thread: Thread): Promise<Composed<string>> {
    return this.host.model.summarize(forModel(snapshot, thread));
  }

  /** One heading per section, offered. Written only if the owner picks it. */
  suggestHeadings(snapshot: string, thread: Thread): Promise<Composed<string>> {
    return this.host.model.suggestHeadings(forModel(snapshot, thread));
  }

  /** Make the Pieces. See graduation.ts for the order of writes and what refuses. */
  graduate(sitting: TFile, snapshot: string, choices: PieceChoice[]): Promise<Graduated> {
    const job = (): Promise<Graduated> => graduate(this.app, sitting, snapshot, choices);
    return oneByOne.run(sitting, () => this.host.stopped?.during(sitting, snapshot, choices, job) ?? job());
  }

  /** What can be taken back from the note the owner is in. */
  graduatesOf(active: TFile): Promise<Graduate[]> {
    return graduatesOf(this.app, active);
  }

  /**
   * Take one graduation back. `agree` is asked first when more than the
   * graduation is touched, and again when the Piece was written in while they
   * read: what they agreed to is what is done. Null when they say no. See
   * take-back.ts for the order of writes and what refuses.
   */
  async takeBack(graduate: Graduate, agree: (plan: TakeBackPlan) => Promise<boolean>): Promise<TakeBackDone | null> {
    let agreed = '';
    for (let i = 0; i < KEEP_ATTEMPTS; i++) {
      if (graduate.piece) await this.surface.settle(graduate.piece);
      await this.surface.settle(graduate.daily);
      const plan = await planTakeBack(this.app, graduate);
      const now = plan.more.join('\n');
      if (now && now !== agreed && !(await agree(plan))) return null;
      agreed = now;
      // From here nobody can type in the Piece: what they typed until now is saved, and looked at once more.
      if (graduate.piece) await this.surface.leave(graduate.piece, graduate.daily);
      try {
        return await oneByOne.run(graduate.daily, () => takeBack(this.app, plan));
      } catch (e) {
        if (!(e instanceof PieceChanged)) throw e;
      }
    }
    throw new Refused(`${nameOf(graduate)} is being written by another program, so nothing was taken back. Try again in a moment.`);
  }

  /**
   * Write an Ask, then put the cursor under it, or say where it went when the
   * owner is reading something else. The Ask always lands in a Sitting; the
   * owner does not always have that Sitting open.
   */
  private async ask(sitting: TFile, question: string, source: Ref, opts: AskOptions = {}): Promise<void> {
    await this.surface.settle(sitting);
    const find = await insertAsk(this.app, sitting, question, source, opts);
    if (!(await this.surface.placeCursor(sitting, find))) this.surface.notice(`Asked in ${sitting.basename}.`);
  }
}

const DEFAULT_TEMPLATE = '## Asked\n';

/**
 * Pure: a day as a Sitting's name, `YYYY-MM-DD`, in local time.
 *
 * This was `moment().format('YYYY-MM-DD')` until 2026-09-17. Obsidian re-exports
 * moment, but its declaration is `import * as Moment from 'moment'`, which
 * resolves to `any` wherever that package is not installed beside it — so the
 * one date in the plugin was an unchecked call, and the community review said
 * so. Four lines of Date owe nothing to a dependency and can be tested.
 */
export function dayStamp(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Today's Sitting as a file, made from Templates/Sitting.md (verbatim) when
 * today has none. Where an Ask goes when the owner is reading something that
 * is not a Sitting.
 */
export async function todaysSitting(app: App, sittingsFolder: string, today: Date = new Date()): Promise<TFile> {
  // Every vault path the plugin builds goes through `normalizePath`: the
  // folder is whatever the owner typed into settings, and it scrubs repeated
  // or backward slashes, leading and trailing ones, and non-breaking spaces.
  const folder = normalizePath(sittingsFolder);
  const path = normalizePath(`${folder}/${dayStamp(today)}.md`);
  const existing = app.vault.getFileByPath(path);
  if (existing) return existing;
  const template = app.vault.getFileByPath(normalizePath('Templates/Sitting.md'));
  const body = template ? await app.vault.cachedRead(template) : DEFAULT_TEMPLATE;
  if (!app.vault.getFolderByPath(folder)) await app.vault.createFolder(folder);
  return app.vault.create(path, body);
}

/** Pure: what the draw says it is choosing among, while roaming. */
export function jarsLine(jars: JarCounts): string {
  const q = `${jars.questions} question${jars.questions === 1 ? '' : 's'}`;
  const p = `${jars.paragraphs} paragraph${jars.paragraphs === 1 ? '' : 's'}`;
  return `roaming · ${q} · ${p}`;
}

/**
 * Pure: what the owner is told when a draw comes back empty. A vault whose
 * jars never held anything and one whose sources are all spent are different
 * facts. Until 2026-09-29 both were "Every source here is answered or already
 * asked", which on a vault with no block ids sent the owner looking for
 * answers that did not exist.
 */
export function emptyDrawLine(jars: JarCounts, target: string | null, writingFolders: string[], bankFolder: string): string {
  if (target) return `Nothing to draw in ${target}: it has no paragraph left to ask about.`;
  if (jars.questions > 0 || jars.paragraphs > 0) {
    return 'Nothing left to draw. Every source here is answered, already asked, or not a paragraph.';
  }
  const folders = writingFolders.filter(Boolean);
  const where = folders.length ? `no paragraphs in ${folders.join(' or ')}` : 'no writing folder is named';
  return `Nothing to draw from: ${where}, and no questions in ${bankFolder}. Name a writing folder or install a bank in settings.`;
}

/** Pure: a thread's sections as the model reads them, block ids taken off. */
function forModel(snapshot: string, thread: Thread): SectionText[] {
  return threadSections(snapshot, thread).map((s) => ({
    question: s.question,
    answer: s.answer.split('\n').map((l) => l.replace(/\s+\^[A-Za-z0-9-]+\s*$/, '')).join('\n').trim(),
  }));
}
