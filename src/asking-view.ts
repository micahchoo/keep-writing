// What a person sees of questions that are being made or that wait: a word in the status bar, a message when they come,
// and a list of all of them. A message or the status bar never takes the focus from the text, also not when it is pressed.

import { Modal, Notice, Platform, setIcon } from 'obsidian';
import type { App } from 'obsidian';
import { UNTIL } from './asking';
import type { Asked, Asking } from './asking';
import type { Standing } from './interview';

/** What has just appeared or changed was not what the finger was on its way to. */
const SETTLE_MS = 600;
const BEGUN_MS = 6000;
const CAME_MS = 12_000;
const LOOK_AGAIN_MS = 400;

const SHOW = 'Show the questions you asked for';

/** A press that leaves the cursor where it is: without this, the next letters typed go nowhere. */
function pressable(el: HTMLElement, press: () => void): void {
  el.addEventListener('mousedown', (e) => e.preventDefault());
  el.addEventListener('click', press);
}

/** The plugin's other messages, one at a time. */
export interface Messages {
  say(message: string): void;
  /** Whether the last one is still on the screen. */
  standing(): boolean;
  /** Take it away: what comes now says the same and more. */
  hide(): void;
}

/** The model-off case has no request and shows none of this. */
export class AskingView {
  private notices = new Map<Asked, Notice>();
  private list: AskingModal | null = null;

  constructor(private app: App, status: HTMLElement, private asking: () => Asking, private run: (job: () => Promise<unknown>) => void, private messages: Messages) {
    status.addClasses(['kw-status', 'mod-clickable', 'kw-none']);
    status.setAttrs({ 'aria-label': SHOW, 'data-tooltip-position': 'top' });
    setIcon(status.createSpan({ cls: 'status-bar-item-icon' }), 'message-circle-question');
    const text = status.createSpan({ cls: 'kw-status-text' });
    let changed = 0;
    this.write = (now) => {
      if (text.getText() === now) return;
      changed = Date.now();
      text.setText(now);
      status.toggleClass('kw-none', !now);
    };
    pressable(status, () => { if (Date.now() - changed >= SETTLE_MS) this.run(() => this.asking().open()); });
  }

  private write: (text: string) => void;

  changed(): void {
    const all = this.asking().requests.list();
    this.write(statusLine(all));
    for (const [request, notice] of this.notices) if (!all.includes(request)) notice.hide();
    this.list?.refresh();
  }

  begun(request: Asked): void {
    if (!request.job || this.list) return;
    this.messages.hide();
    this.tell(request, this.asking().begun(request), BEGUN_MS, [
      ['Stop', () => this.messages.say(this.asking().stop(request))],
    ], 0);
  }

  arrived(request: Asked): void {
    if (this.list) return;
    // A phone shows one message in front of the others, the oldest. Behind it this one would pass unseen.
    if (Platform.isMobile) {
      if (this.messages.standing()) {
        window.setTimeout(() => { if (!request.job && this.asking().requests.list().includes(request)) this.arrived(request); }, LOOK_AGAIN_MS);
        return;
      }
      this.quiet();
    }
    const asking = this.asking();
    this.tell(request, asking.news(request), CAME_MS, [
      request.questions.length ? ['See them', () => this.run(() => asking.show(request))] : ['Try again', () => asking.retry(request)],
      ['Later', () => {}],
    ], SETTLE_MS, asking.about(request));
  }

  open(): void {
    this.list?.close();
    this.quiet();
    const list = new AskingModal(this.app, this.asking(), this.run, () => { if (this.list === list) this.list = null; });
    this.list = list;
    list.open();
  }

  close(): void {
    this.list?.close();
    this.quiet();
  }

  /** Take the messages away. What they told of stays. */
  quiet(): void {
    for (const notice of this.notices.values()) notice.hide();
    this.notices.clear();
  }

  /** One message for one request: the next takes the place of the last. One that nobody called for takes no press for `settle`. */
  private tell(request: Asked, text: string, ms: number, buttons: [text: string, press: () => void][], settle: number, about?: string): void {
    this.notices.get(request)?.hide();
    const body = createFragment();
    const el = body.createDiv();
    el.createDiv({ text });
    if (about) el.createDiv({ text: about, cls: 'kw-note' });
    const row = el.createDiv({ cls: 'kw-place-actions' });
    const shown = Date.now();
    const notice = new Notice(body, ms);
    for (const [name, press] of buttons) {
      pressable(row.createEl('button', { text: name }), () => {
        if (Date.now() - shown < settle || this.notices.get(request) !== notice) return;
        this.notices.delete(request);
        press();
      });
    }
    this.notices.set(request, notice);
  }
}

/** Pure: the word in the status bar. No clock: it would move what stands beside it. */
export function statusLine(all: readonly Pick<Asked, 'job' | 'questions'>[]): string {
  const ready = all.filter((r) => r.questions.length).length;
  const making = all.some((r) => r.job);
  if (ready) return `Questions wait${ready > 1 ? ` (${ready})` : ''}${making ? ', more being made' : ''}`;
  if (making) return 'Making questions';
  return all.length ? 'No questions came' : '';
}

interface Row {
  request: Asked;
  standing: Standing;
  /** Said of a request that was ended here. Its row stays, or the next would come under the finger. */
  ended: string | null;
  draw(): void;
}

/** Everything asked for, a row each. Rows never move and never go while it is open. */
class AskingModal extends Modal {
  private rows: Row[] = [];
  private changedAt = 0;
  private foot!: HTMLElement;

  constructor(app: App, private asking: Asking, private run: (job: () => Promise<unknown>) => void, private closed: () => void) {
    super(app);
  }

  override onOpen(): void {
    this.setTitle('Questions you asked for');
    // A key held down is one press.
    this.contentEl.addEventListener('keydown', (e) => { if (e.repeat && e.key === 'Enter') e.preventDefault(); });
    const list = this.contentEl.createDiv();
    this.foot = this.contentEl.createDiv({ cls: 'kw-around' });
    for (const request of this.asking.requests.list()) this.rows.push(this.row(list, request));
    this.refresh();
    for (const row of this.rows) this.look(row);
  }

  override onClose(): void {
    this.contentEl.empty();
    this.closed();
  }

  refresh(): void {
    this.changedAt = Date.now();
    for (const row of this.rows) row.draw();
    const out = this.asking.requests.stillOut;
    this.foot.setText(`${UNTIL}${out ? ' Your server may still be at work on a request that you stopped, so a new one can take longer.' : ''}`);
  }

  /** Whether the words are still there. Read from the note, so it comes a moment later. */
  private look(row: Row): void {
    this.run(async () => {
      row.standing = await this.asking.standing(row.request);
      if (row.standing !== 'same') this.refresh();
    });
  }

  private row(list: HTMLElement, request: Asked): Row {
    const { asking } = this;
    const el = list.createDiv({ cls: 'kw-asked' });
    el.createDiv({ text: asking.about(request) });
    const state = el.createDiv({ cls: 'kw-note', attr: { 'aria-live': 'polite' } });
    const buttons = el.createDiv({ cls: 'kw-place-actions' });
    const first = buttons.createEl('button', { cls: 'mod-cta' });
    const second = buttons.createEl('button');
    const row: Row = {
      request,
      standing: 'same',
      ended: null,
      draw: () => {
        const has = request.questions.length > 0;
        const there = asking.requests.list().includes(request);
        state.setText(there ? [row.ended, asking.state(request, row.standing)].filter(Boolean).join(' ') : row.ended ?? 'Not here any more.');
        first.setText(has || request.job ? 'See them' : 'Try again');
        first.disabled = !there || (has ? row.standing === 'gone' : !!request.job);
        second.setText(request.job ? 'Stop' : 'Let go');
        second.disabled = !there;
      },
    };
    const press = (el: HTMLButtonElement, act: () => void): void => {
      el.addEventListener('click', () => { if (Date.now() - this.changedAt >= SETTLE_MS) act(); });
    };
    press(first, () => {
      if (request.questions.length) {
        this.close();
        this.run(() => asking.show(request));
        return;
      }
      row.ended = null;
      asking.retry(request);
    });
    press(second, () => {
      if (request.job) row.ended = asking.stop(request);
      else {
        row.ended = 'Let go.';
        asking.requests.drop(request);
      }
      this.refresh();
    });
    return row;
  }
}
