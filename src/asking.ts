// Asking the model for questions, and what a person can do with them: see them, ask for others, stop, let go.
//
// The Interview composes and writes; requests.ts holds what is under way and what waits. Here they meet: what a press
// means when there is something already, which list opens, and every sentence about it. Nothing here opens by itself.

import type { App, TFile } from 'obsidian';
import { goneLine } from './interview';
import type { Interview, KeptAnswer, Picked, Reach, Standing } from './interview';
import { REVISIT_FALLBACK } from './interview';
import type { RevisitCandidate } from './model';
import { choose } from './modals';
import type { Choice } from './modals';
import type { Paragraph } from './paragraphs';
import { excerptOf } from './place';
import type { Found } from './place';
import { modelFailureLine, refusalLine } from './refusal';
import { Requests } from './requests';
import type { Request } from './requests';

/** What questions are about. `read` is the answer as it was sent, once it was. */
type Subject =
  | { kind: 'answer'; answer: KeptAnswer; words: string; read: string | null; pressed: number; tried: boolean }
  | { kind: 'paragraph'; sitting: TFile; paragraph: Paragraph; place: Found | null };

export type Asked = Request<Subject, RevisitCandidate>;

export interface AskingHost {
  app: App;
  interview(): Interview;
  modelOn(): boolean;
  say(message: string): void;
  run(job: () => Promise<unknown>): void;
  /** The same for a press that leads into a note, where what is typed meanwhile has to go. */
  into(job: () => Promise<unknown>): void;
  /** Show what is under way or waiting, one row for each. */
  list(): void;
  /** A request was made: say so, with a way to stop it. */
  begun(request: Asked): void;
  changed(): void;
  /** A list opens: take the messages away, which on a phone would cover it. */
  opening(): void;
  /** Questions have come, or none could. Told, and nothing more: the owner may be in the middle of a word. */
  arrived(request: Asked): void;
}

/** Two presses this close, or a key held down, are one press. */
const ONE_PRESS_MS = 1000;
/** Enough of the words to know them by. */
const WORDS = 60;

const NOTHING_TO_ASK = 'The model had no usable question about this answer.';
const NO_OTHERS = 'No different questions this time.';
export const SETTINGS_CHANGED = 'The AI settings were changed while these were being made, so it was stopped.';
/** The whole of what is true after a restart. */
export const UNTIL = 'They wait until you pick one, let them go, or close Obsidian.';

const DIFFERENT = Symbol('different questions');
const LET_GO = Symbol('let these go');

export class Asking {
  readonly requests = new Requests<Subject, RevisitCandidate>(
    { changed: () => this.host.changed(), arrived: (request) => this.host.arrived(request) },
    refusalLine,
  );
  /** Picked from, and being written: a second pick from another list of the same questions is no second question. */
  private taking = new Set<Asked>();
  /** The list that is open, and of what: called for twice, it is still one list. */
  private showing: { list: { onScreen: boolean; close(): void }; questions: RevisitCandidate[] } | null = null;

  constructor(private host: AskingHost) {}

  private get interview(): Interview {
    return this.host.interview();
  }

  // -------------------------------------------------------------------------
  // Asking

  /**
   * Follow-ups for an answer that is kept. When this answer had a request at the press, the press is about that one: what
   * waits is shown, and what is being made goes on. `had` is looked up at the press (`at`) and not by the id here: an
   * answer whose first words are new gets a second id, and is still the same answer.
   */
  followUp(answer: KeptAnswer, words: string, had: Asked | null): void {
    const now = Date.now();
    if (had?.subject.kind === 'answer' && this.requests.list().includes(had)) {
      const again = now - had.subject.pressed < ONE_PRESS_MS;
      had.subject.pressed = now;
      if (again) return;
      if (had.job) this.host.say(had.job.sent ? 'Follow-ups for this answer are being made already.' : 'Follow-ups for this answer stand in line already.');
      else if (had.questions.length) this.host.run(() => this.show(had));
      else this.retry(had);
      return;
    }
    if (!this.host.modelOn()) {
      this.host.say('AI questions are off in settings, so there is no follow-up.');
      return;
    }
    const subject: Subject = { kind: 'answer', answer, words, read: null, pressed: now, tried: false };
    this.host.begun(this.requests.add(subject, async (signal, shown) => {
      const { questions, error, read } = await this.interview.followUps(answer, shown.map((q) => q.question), signal);
      // What an earlier try read stays, while its questions do: also when this one was stopped, and its reply came later.
      if (!signal.aborted && (questions.length || subject.read === null)) subject.read = read;
      const none = error ? modelFailureLine(error) : shown.length ? NO_OTHERS : NOTHING_TO_ASK;
      return { questions: questions.map((question) => ({ question })), trouble: questions.length ? null : none };
    }));
  }

  /** Questions about a paragraph. It is never a dead end: with nothing composed, there is the one fixed question. */
  paragraph(sitting: TFile, paragraph: Paragraph, reach: Reach, place: Found | null = null): void {
    const subject: Subject = { kind: 'paragraph', sitting, paragraph, place };
    if (!this.host.modelOn()) {
      // Nothing is waited for, so the list belongs to the press.
      choose(this.host.app, [{ value: REVISIT_FALLBACK, title: REVISIT_FALLBACK }], paragraph.title, (question) =>
        this.host.into(() => this.interview.acceptFrom(sitting, paragraph, { question }, place)));
      return;
    }
    this.host.begun(this.requests.add(subject, async (signal) => {
      const { candidates, error } = await this.interview.offerFrom(paragraph, reach, signal);
      return { questions: candidates.length ? candidates : [{ question: REVISIT_FALLBACK }], trouble: error ? modelFailureLine(error) : null };
    }));
  }

  retry(request: Asked): void {
    if (request.job) return;
    if (!this.host.modelOn()) {
      this.host.say('AI questions are off in settings, so nothing can be made.');
      return;
    }
    if (request.subject.kind === 'answer') request.subject.tried = true;
    this.requests.again(request);
    this.host.begun(request);
  }

  /**
   * A note got another name. Obsidian changes its own object, which is the one held here, but not after a sync deleted the
   * note and wrote it again: then it is another object, and the one held here keeps the old name.
   */
  renamed(file: TFile, from: string): void {
    for (const { subject } of this.requests.list()) {
      const held: { file: TFile }[] = subject.kind === 'answer' ? [subject.answer] : [subject.paragraph];
      for (const h of held) if (h.file.path === from) h.file = file;
      if (subject.kind === 'paragraph' && subject.sitting.path === from) subject.sitting = file;
    }
  }

  // -------------------------------------------------------------------------
  // Stopping

  /** The request for the answer at this line, if there is one. */
  at(picked: Picked): Asked | null {
    return this.requests.list().find(({ subject }) => subject.kind === 'answer' && this.interview.isIn(subject.answer, picked)) ?? null;
  }

  /** Stop one, and say what is true of it. */
  stop(request: Asked): string {
    const was = this.requests.stop(request);
    if (was === 'idle') return request.questions.length ? 'The questions had come already. They wait for you.' : 'It had ended already.';
    return `${was === 'unsent' ? 'Stopped before it was sent.' : `Stopped. ${STILL_OUT}`}${request.questions.length ? ' The questions from before still wait.' : ''}`;
  }

  stopAll(): string {
    const under = this.requests.list().filter((r) => r.job);
    if (under.length === 0) return 'No questions are being made.';
    if (under.length === 1 && under[0]) return this.stop(under[0]);
    const sent = under.some((r) => r.job?.sent);
    // Those in line first, or stopping one would send the next.
    for (const request of [...under].sort((a, b) => Number(!!a.job?.sent) - Number(!!b.job?.sent))) this.requests.stop(request);
    return `Stopped all ${under.length}.${sent ? ` ${STILL_OUT}` : ''}`;
  }

  // -------------------------------------------------------------------------
  // Seeing

  /** Asked for by a command or a click: the questions, when there is one lot and nothing else to say; else the rows. */
  async open(): Promise<void> {
    const all = this.requests.list();
    const [only] = all;
    if (!only) this.host.say('No questions wait, and none are being made.');
    else if (all.length === 1 && only.questions.length && !only.job) await this.show(only);
    else this.host.list();
  }

  /** The questions, to pick from. When the words they are about are gone they cannot be asked, and the rows say so. */
  async show(request: Asked): Promise<void> {
    const standing = await this.standing(request);
    if (!this.requests.list().includes(request) || !request.questions.length) return;
    if (standing === 'gone') {
      this.host.list();
      return;
    }
    const { subject } = request;
    const rows: Choice<RevisitCandidate | typeof DIFFERENT | typeof LET_GO>[] = request.questions.map(candidateChoice);
    if (subject.kind === 'answer' && !request.job) rows.push({ value: DIFFERENT, title: 'Different questions', note: standing === 'changed' ? 'Ask again, about your answer as it is now' : 'Ask again, leaving out the ones shown here', sticky: true });
    rows.push({ value: LET_GO, title: 'Let these go', note: 'They are not kept anywhere', sticky: true });
    const { questions } = request;
    if (this.showing?.list.onScreen) {
      if (this.showing.questions === questions) return;
      this.showing.list.close();
    }
    this.host.opening();
    const head = [this.about(request), standing === 'changed' ? CHANGED : '', request.trouble ?? ''].filter(Boolean);
    const list = choose(this.host.app, rows, 'Pick a question', (value) => {
      if (value === LET_GO) this.requests.drop(request);
      else if (value === DIFFERENT) this.host.run(async () => this.retry(request));
      else this.host.into(() => this.take(request, value));
    }, { head, foot: UNTIL });
    this.showing = { list, questions };
  }

  private async take(request: Asked, picked: RevisitCandidate): Promise<void> {
    if (this.taking.has(request)) return;
    if (!this.requests.list().includes(request)) {
      this.host.say('This list was of questions that are gone. Nothing was asked.');
      return;
    }
    this.taking.add(request);
    const { subject } = request;
    try {
      const asked = subject.kind === 'answer'
        ? await this.interview.acceptFollowUp(subject.answer, picked.question)
        : await this.interview.acceptFrom(subject.sitting, subject.paragraph, picked, subject.place);
      if (asked) this.requests.drop(request);
    } finally {
      this.taking.delete(request);
    }
  }

  // -------------------------------------------------------------------------
  // Saying

  async standing({ subject }: Asked): Promise<Standing> {
    if (subject.kind === 'paragraph') return this.interview.paragraphStands(subject.paragraph);
    return subject.read === null ? 'same' : this.interview.answerStands(subject.answer, subject.read);
  }

  /** The words the questions are about, and where these are. */
  about({ subject }: Asked): string {
    const [words, file] = subject.kind === 'answer' ? [subject.read ?? subject.words, subject.answer.file] : [subject.paragraph.text, subject.paragraph.file];
    return `“${excerptOf(words, WORDS)}” · ${file.basename}`;
  }

  /** One line on where a request is. */
  state(request: Asked, standing: Standing): string {
    const { job, questions, trouble, subject } = request;
    const lines: string[] = [];
    if (questions.length) lines.push(`${count(request)} ${questions.length === 1 ? 'waits' : 'wait'}.`);
    if (job) lines.push(`${questions.length ? 'Different ones are' : `${subject.kind === 'answer' ? 'Follow-ups' : 'Questions'} are`} ${job.sent ? `being made, sent at ${clock(job.sent)}.` : 'in line, and are sent when the ones before them have come.'}`);
    if (trouble) lines.push(sentence(trouble));
    if (standing === 'changed') lines.push(CHANGED);
    if (standing === 'gone') lines.push(subject.kind === 'answer' ? goneLine(subject.answer.file) : `The paragraph in ${subject.paragraph.file.basename} is gone or was changed.`, ...(questions.length ? ['They cannot be asked while it is so.'] : []));
    return lines.join(' ');
  }

  /** What is said when a request is made. For an answer it stands in place of the message that the answer is kept. */
  begun({ subject, job }: Asked): string {
    // Only the press itself kept it: at a later try the answer can be gone.
    const kept = subject.kind === 'answer' && !subject.tried ? 'Your answer is kept. ' : '';
    return job?.sent
      ? `${kept}Questions are being made. Write on: they will wait for you, and no list opens by itself.`
      : `${kept}The questions stand in line, and are made after the ones before them. Write on: they will wait for you.`;
  }

  /** What is said when a try has ended. */
  news({ subject, questions, trouble }: Asked): string {
    if (!trouble) return `${count({ subject, questions })} ${questions.length === 1 ? 'is' : 'are'} ready.`;
    if (!questions.length) return trouble;
    return `${sentence(trouble)} ${subject.kind === 'answer' ? 'The ones from before still wait.' : 'One fixed question waits instead.'}`;
  }
}

/** Obsidian's own request function has no way to call a request back, so this is all that can be promised. */
const STILL_OUT = 'Nothing more is sent, and the reply will not be used. Your server may still work on it for a while.';
const CHANGED = 'Your answer has changed since these were made.';

const count = ({ subject, questions }: Pick<Asked, 'subject' | 'questions'>): string =>
  `${questions.length} ${subject.kind === 'answer' ? 'follow-up' : 'question'}${questions.length === 1 ? '' : 's'}`;

/** A server's own words end as they like. */
const sentence = (text: string): string => (/[.!?…]$/.test(text) ? text : `${text}.`);

const clock = (at: Date): string => at.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

/** Pure: one composed question as a row, with its due marker when it has one. */
function candidateChoice(candidate: RevisitCandidate): Choice<RevisitCandidate> {
  const row: Choice<RevisitCandidate> = { value: candidate, title: candidate.question };
  if (candidate.dueDays !== undefined) row.note = `due in ${candidate.dueDays} days`;
  return row;
}
