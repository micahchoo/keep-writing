// What the owner asked the model for, and what came of it.
//
// A model on a person's own computer can take minutes. Until 2026-12-23 the reply opened a list over whatever they
// were doing by then: of 39 letters typed after the press, 21 went into the list. And it was given up after 30 seconds.
// So what came waits here until its owner asks for it, or lets it go.
//
// This is state, and the Interview holds none. The plugin owns it (main.ts), as it owns which press is under way: a
// modal cannot, because the point is that none is open. It is in memory only. Closing Obsidian ends it, and the screen says so.
//
// One request is with the server at a time. A server at home answers one after the other anyway; and what still stands in
// line can be stopped so that it is never sent, which is not so for a request that has left (Obsidian's requestUrl cannot be recalled).
//
// Nothing here knows the vault, the DOM or `obsidian`.

/** What one try brought: questions, or the line that says why there are none. Both, when old ones stand in for new. */
export interface Brought<Q> {
  questions: Q[];
  trouble: string | null;
}

/** One try. `shown` is every question offered before, to be left out. Once `signal` is aborted nothing more may be sent. */
export type Compose<Q> = (signal: AbortSignal, shown: Q[]) => Promise<Brought<Q>>;

interface Job {
  stop: AbortController;
  sent: Date | null;
}

export interface Request<S, Q> {
  readonly subject: S;
  readonly compose: Compose<Q>;
  /** What waits to be picked from. A new try that brings nothing leaves the old ones. */
  questions: Q[];
  /** Every question offered so far. */
  shown: Q[];
  /** Why the last try brought none. */
  trouble: string | null;
  /** The try under way: in line while it has no `sent`. */
  job: Job | null;
}

/** What stopping did: nothing had been sent, a request is out that cannot be recalled, or there was nothing to stop. */
export type Stopped = 'unsent' | 'sent' | 'idle';

export interface Watcher<S, Q> {
  /** Something changed, by the owner's hand or not. */
  changed(): void;
  /** A try came to its end by itself. */
  arrived(request: Request<S, Q>): void;
}

export class Requests<S, Q> {
  private all: Request<S, Q>[] = [];
  private line: Request<S, Q>[] = [];
  private running: Job | null = null;
  private loose = 0;

  constructor(private watcher: Watcher<S, Q>, private lineOf: (e: unknown) => string) {}

  list(): readonly Request<S, Q>[] {
    return this.all;
  }

  /** Requests that were stopped after they had left, and that the server has not answered yet as far as we know. */
  get stillOut(): number {
    return this.loose;
  }

  add(subject: S, compose: Compose<Q>): Request<S, Q> {
    const request: Request<S, Q> = { subject, compose, questions: [], shown: [], trouble: null, job: null };
    this.all.push(request);
    this.again(request);
    return request;
  }

  /** Try once more. What is there already stays until something better comes. */
  again(request: Request<S, Q>): void {
    if (request.job || !this.all.includes(request)) return;
    request.trouble = null;
    request.job = { stop: new AbortController(), sent: null };
    this.line.push(request);
    this.next();
    this.watcher.changed();
  }

  /** End the try under way. Questions that are there already are not lost by it. */
  stop(request: Request<S, Q>): Stopped {
    const done = this.halt(request);
    if (done === 'idle') return done;
    if (request.questions.length === 0) this.all = this.all.filter((r) => r !== request);
    this.next();
    this.watcher.changed();
    return done;
  }

  /** Let it go: the try, and what came. */
  drop(request: Request<S, Q>): void {
    this.halt(request);
    this.all = this.all.filter((r) => r !== request);
    this.next();
    this.watcher.changed();
  }

  /** End every try under way, and say why where each is shown. */
  interrupt(why: string): void {
    const under = this.all.filter((r) => r.job);
    for (const request of under) {
      this.halt(request);
      request.trouble = why;
    }
    if (under.length) this.watcher.changed();
  }

  /** The plugin goes: nothing more is sent, and nobody is told. */
  clear(): void {
    for (const request of this.all) this.halt(request);
    this.all = [];
  }

  private halt(request: Request<S, Q>): Stopped {
    const { job } = request;
    if (!job) return 'idle';
    job.stop.abort();
    request.job = null;
    this.line = this.line.filter((r) => r !== request);
    if (!job.sent) return 'unsent';
    this.running = null;
    this.loose++;
    return 'sent';
  }

  private next(): void {
    if (this.running) return;
    const request = this.line.shift();
    if (!request?.job) return;
    request.job.sent = new Date();
    this.running = request.job;
    void this.send(request, request.job);
  }

  private async send(request: Request<S, Q>, job: Job): Promise<void> {
    let brought: Brought<Q>;
    try {
      brought = await request.compose(job.stop.signal, [...request.shown]);
    } catch (e) {
      brought = { questions: [], trouble: this.lineOf(e) };
    }
    if (job.stop.signal.aborted) {
      this.loose--;
      this.watcher.changed();
      return;
    }
    request.job = null;
    this.running = null;
    if (brought.questions.length) {
      request.questions = brought.questions;
      request.shown = [...request.shown, ...brought.questions];
    }
    request.trouble = brought.trouble;
    this.next();
    this.watcher.changed();
    this.watcher.arrived(request);
  }
}
