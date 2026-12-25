// keep-writing: the vault interviews its owner. See CONTEXT.md.
//
// Write surface, whole: frontmatter properties (properties.ts), a block
// id appended to a paragraph (blocks.ts), and `> [!ask]` callouts (asks.ts).
//
// Read surface: none of its own. There were two ItemViews until 2026-09-17 —
// one drawing the offers, one drawing the typed links of a note. Obsidian
// already draws the second (the backlinks pane, the properties sidebar), and
// the first only ever showed an offer the owner was about to answer, which is
// what a modal is for. What is left is commands.

import { MarkdownView, Notice, Platform, Plugin, TFile, editorInfoField } from 'obsidian';
import type { App, Menu, WorkspaceLeaf } from 'obsidian';
import { CUSTOM_BANK, askedIn } from './bank';
import type { Drawn } from './bank';
import { Asking, SETTINGS_CHANGED } from './asking';
import { AskingView } from './asking-view';
import { carryCursor, notUndone } from './carried-cursor';
import { idStays } from './id-stays';
import { endsKeptAnswer, pickAnswer, sameAnswer } from './asks';
import type { FindLine, PickedAnswer } from './asks';
import { Interview, dayStamp, emptyDrawLine, jarsLine } from './interview';
import type { Again, Picked } from './interview';
import { createModel, fetcher } from './model';
import type { Model } from './model';
import { BankInstallModal, offerBankUpdate } from './bank-modals';
import { INVITATION_WHERE, LENS_VERSION, REVISIT_WHERE, readLens, upgradeLens } from './lens';
import { GraduateModal } from './graduate-modal';
import { StoppedGraduation } from './stopped-graduation';
import { canTakeBack, nameOf } from './take-back';
import type { Graduate } from './take-back';
import { agreeToTakeBack, sayGraduated } from './take-back-modal';
import { AskOwnModal, choose } from './modals';
import { doctorLine, runDoctor, skippedLines } from './doctor';
import type { Finding } from './doctor';
import type { Choice } from './modals';
import { sittingName } from './paragraphs';
import { hasLoaded, openView, saveEditors, textNow } from './note-write';
import { WrittenIn } from './written-in';
import { RETURN_TO, answerCursor, cursorAt, spotAt } from './place';
import type { Cursor, Found } from './place';
import { LeftOpenModal } from './left-open-modal';
import { OwnQuestionsModal } from './own-questions-modal';
import { endPress } from './one-press';
import { oldText } from './read-again';
import type { OldText } from './read-again';
import { ReadAgainModal } from './read-again-modal';
import type { LeftAt } from './read-again-modal';
import { LeaveModal, PlaceModal, PlaceNotice, Typing, isTodaysNote } from './place-offer';
import { formatRef } from './refs';
import { Refused, refusalLine } from './refusal';
import { DEFAULT_SETTINGS, KeepWritingSettingTab, keepBanksFresh, keepFoldersFresh, readSettings, refusedIn, settingsToSave } from './settings';
import { STARTER_BANK } from './starter-bank';
import { TypedAhead } from './typed-ahead';
import type { KeepWritingSettings, ReadSettings } from './settings';
import { isSitting } from './target';
import { findServers as probeServers } from './endpoint';
import { DayModal } from './day-modal';
import { sayDay } from './day-words';
import type { DueAsk } from './due';
import { DAY_FORMAT, dailyNotesOf, isNamedNow, isNewDay, sharesDailyFolder } from './daily';
import { SetupModal } from './setup-modal';
import { lineOf } from './across-days';
import type { ThreadEntry } from './across-days';
import { ThreadPageModal } from './thread-page-modal';
import type { Probe } from './endpoint';

// What the plugin does, as the command palette names it.
const DRAW = 'Draw a question';
const ASK_SELECTION = 'Ask about the selection';
const FINISH = 'Finish for now';
const MARK = 'Mark this answer done, and follow up';
/** What MARK is called in the menu of an answer that is done already. */
const FOLLOW_UP = 'Ask a follow-up';
/** And of one whose follow-ups are being made, or wait. */
const STOP_THIS = 'Stop the follow-ups';
const SEE_THESE = 'See the follow-ups';
const SHOW_QUESTIONS = 'Show the questions you asked for';
const LEFT_OPEN = 'Show the questions you left open';
const READ_AGAIN = 'Read an old text again';
const ANSWER_AGAIN = 'Answer this question again';
const THREAD = 'Read this thread across days';
const STOP_QUESTIONS = 'Stop making questions';
const ON_A_DAY = 'Ask me this on another day';
const LEAVE = 'Leave a place to return to';
const LEAVE_WORDS = 'Leave a place, in your own words';
const RETURN = 'Return to the place you left';
const INSTALL = 'Choose question banks to install';
const SET_UP = 'Set up keep-writing';
const UPDATE = 'Add new questions to installed banks';
const GRADUATE = 'Graduate threads to pieces';
const TAKE_BACK = 'Take back a graduation';
const COLLECT = 'Collect questions from your old notes';
const DOCTOR = 'Check and repair the question banks';

/**
 * `MenuItem.setSubmenu` is absent from the published typings and present in
 * the app: Obsidian builds its own menus with it — `setSubmenu().addItem(e =>
 * e.setSection(...))` reads straight out of obsidian.asar, checked 2026-09-17
 * against the installed 1.13. This is the one place the plugin reaches past
 * its types, and it is a menu: nothing the interview does depends on it.
 *
 * Because it is undocumented it may be absent, and calling it then throws
 * inside an `editor-menu` handler — which would take out the WHOLE right-click
 * menu, Obsidian's own items included, not just ours. So it is tested for, and
 * the actions go flat in their own section when it is missing.
 */
type Submenuable = { setSubmenu(): Menu };

/** Names the submenu, and groups the actions when there is none. */
const SECTION = 'keep-writing';

/** One right-click action: what it says, its icon, what it runs. */
export interface MenuAction {
  title: string;
  icon: string;
  run: () => void;
}

/**
 * Put the actions on the editor's context menu: under one `keep-writing`
 * submenu where this build has submenus, flat in their own section where it
 * does not. Flat on a phone even where submenus exist: a nested menu wants a
 * hover and a second precise tap, and a touch screen has neither.
 */
export function addMenuActions(menu: Menu, actions: MenuAction[], mobile: boolean): void {
  const [head, ...rest] = actions;
  if (!head) return;
  const nested: { menu?: Menu } = {};
  // One item decides the layout: it becomes the submenu when there are
  // submenus, and the first action itself when there are none, so the probe
  // costs no empty row.
  menu.addItem((item) => {
    const nest = (item as Partial<Submenuable>).setSubmenu;
    if (!mobile && typeof nest === 'function') {
      item.setTitle(SECTION).setIcon('message-circle-question');
      nested.menu = nest.call(item);
    } else {
      item.setTitle(head.title).setIcon(head.icon).setSection(SECTION).onClick(head.run);
    }
  });
  if (nested.menu) {
    for (const a of actions) nested.menu.addItem((i) => i.setTitle(a.title).setIcon(a.icon).onClick(a.run));
  } else {
    for (const a of rest) menu.addItem((i) => i.setTitle(a.title).setIcon(a.icon).setSection(SECTION).onClick(a.run));
  }
}

/**
 * Pure: what can be done with the answer at the cursor. Finish comes first and
 * is always there. The Follow-up is left out when AI questions are off, where
 * the two would do the same thing; its command stays, because a hotkey may
 * hold it.
 */
export function answerActions(kept: boolean, modelOn: boolean, finish: () => void, followUp: () => void, under: { making: boolean; act: () => void } | null = null): MenuAction[] {
  const actions: MenuAction[] = [{ title: FINISH, icon: 'check', run: finish }];
  if (under) actions.push({ title: under.making ? STOP_THIS : SEE_THESE, icon: under.making ? 'circle-stop' : 'messages-square', run: under.act });
  else if (modelOn) actions.push({ title: kept ? FOLLOW_UP : MARK, icon: 'message-circle-reply', run: followUp });
  return actions;
}

/** An answer being kept, so that a second press on it is weighed against the first. */
interface Keeping {
  /** Null when the cursor was in no answer: it is only refused. */
  picked: PickedAnswer | null;
  /** Whether Follow-ups are asked for once it is kept. Finish takes that back. */
  followUp: boolean;
}

export default class KeepWritingPlugin extends Plugin {
  override settings: KeepWritingSettings = { ...DEFAULT_SETTINGS };
  model!: Model;
  interview!: Interview;
  /** Set on unload. A modal or a model reply can outlive the plugin; neither may act after it. */
  private unloaded = false;
  private asking!: Asking;
  private askingView!: AskingView;
  /** Every answer now being kept. Questions that are made for one after that are `asking`'s. */
  private under = new Set<Keeping>();
  /** Settles when the answer now being kept is written. */
  private keeping: Promise<void> | undefined;
  /** The Interview's last message. The next replaces it, so two presses never leave two on the screen. */
  private said: Notice | null = null;
  private placeNotice!: PlaceNotice;
  stopped!: StoppedGraduation;
  private typing = new Typing();
  private ahead!: TypedAhead;
  /** Words typed for a place and not saved, because the form was closed. Offered when it opens again. */
  private placeDraft = '';

  override async onload(): Promise<void> {
    await this.loadSettings();
    this.register(() => { this.unloaded = true; });
    this.model = this.buildModel();
    this.ahead = new TypedAhead(this.app, (words) => { new Notice(`What you typed is not in a note, because the note was not open. Your words: “${words}”`, 0); });
    this.register(() => { this.ahead.end(); });
    this.interview = new Interview(this, {
      placeCursor: (file, find) => this.placeCursor(file, find),
      notice: (message) => this.say(message),
      settle: (file) => settle(this.app, file),
      leave: (from, to) => this.leaveNote(from, to),
    });

    this.stopped = new StoppedGraduation(this.app, `${this.dataFolder}/graduating.json`);
    this.app.workspace.onLayoutReady(() => this.run(async () => {
      const said = await this.stopped.goOn(() => this.unloaded);
      if (said && !this.unloaded) new Notice(said, WORDS_MS);
    }));

    this.asking = new Asking({
      app: this.app,
      interview: () => this.interview,
      modelOn: () => this.model.available,
      say: (message) => this.say(message),
      run: (job) => this.run(job),
      into: (job) => this.into(job),
      list: () => this.askingView.open(),
      begun: (request) => this.askingView.begun(request),
      changed: () => this.askingView.changed(),
      opening: () => this.askingView.quiet(),
      arrived: (request) => this.askingView.arrived(request),
    });
    this.askingView = new AskingView(this.app, this.addStatusBarItem(), () => this.asking, (job) => this.run(job), {
      say: (message) => this.say(message),
      standing: () => !!this.said?.messageEl.isConnected,
      hide: () => this.said?.hide(),
    });
    this.register(() => { this.asking.requests.clear(); this.askingView.close(); this.leftOpen?.close(); this.ownQuestions?.close(); this.reading?.close(); this.thread?.close(); });

    this.registerEvent(this.app.vault.on('rename', (file, from) => { if (file instanceof TFile) this.asking.renamed(file, from); }));

    this.registerEditorExtension([carryCursor, notUndone, idStays((state, line, id) => {
      const file = state.field(editorInfoField, false)?.file;
      return !!file && isSitting(file, this.settings.sittingsFolder) && endsKeptAnswer(this.app, file, state.doc.toString(), line.number - 1, id);
    })]);

    // A Sitting nobody has written in yet is a blank page, and the blank page
    // is the failure mode the owner named. Whoever makes the note — this
    // plugin, the daily-notes plugin, a template, or the owner by hand — one
    // Bank question goes into it. No model call on this path: see
    // `Interview#seed`.
    //
    // Registered only once the layout is ready, because `create` fires for
    // every note in the vault while Obsidian indexes it at startup.
    //
    // When the owner's first move of the day IS the draw, the Sitting is born
    // here and the draw appends its own Ask beside the seeded one. Two
    // questions in a fresh note, which is what both of those things mean.
    this.app.workspace.onLayoutReady(() => {
      this.registerEvent(
        this.app.vault.on('create', (file) => {
          if (file instanceof TFile && isSitting(file, this.settings.sittingsFolder) && isNewDay(this.app, file, this.settings.sittingsFolder, dayStamp(new Date()))) {
            const written = new WrittenIn(this.app, file);
            this.run(() => this.interview.seed(file, written).finally(() => { written.stop(); }));
          }
        }),
      );
    });

    this.app.workspace.onLayoutReady(() => {
      this.offerSetup();
      this.run(() => this.offerNewQuestions());
    });

    this.offerPlaceWhenDue();

    this.addRibbonIcon('message-circle-question', 'Draw a question', () => this.run(() => this.drawQuestion()));

    this.addCommand({ id: 'draw-question', name: DRAW, icon: 'message-circle-question', callback: () => this.run(() => this.drawQuestion()) });
    // The icons are what a phone's toolbar shows, and all it shows.
    this.addCommand({
      id: 'finish-answer',
      name: FINISH,
      icon: 'check',
      editorCallback: (editor, view) => {
        if (view instanceof MarkdownView) this.run(() => this.finishUnderCursor(view, editor.getCursor().line));
      },
    });
    this.addCommand({
      id: 'mark-answer-under-cursor',
      name: MARK,
      icon: 'message-circle-reply',
      editorCallback: (editor, view) => {
        if (view instanceof MarkdownView) this.run(() => this.markUnderCursor(view, editor.getCursor().line));
      },
    });
    this.addCommand({ id: 'show-questions', name: SHOW_QUESTIONS, icon: 'messages-square', callback: () => this.run(() => this.asking.open()) });
    this.addCommand({ id: 'show-open-questions', name: LEFT_OPEN, icon: 'message-circle-dashed', callback: () => this.openLeftOpen() });
    this.addCommand({ id: 'collect-own-questions', name: COLLECT, icon: 'text-search', callback: () => this.openOwnQuestions() });
    this.addCommand({ id: 'read-again', name: READ_AGAIN, icon: 'book-open', callback: () => this.openReadAgain() });
    this.addCommand({
      id: 'answer-again',
      name: ANSWER_AGAIN,
      icon: 'repeat-2',
      editorCallback: (editor, view) => {
        if (view instanceof MarkdownView) this.answerAgain(view, editor.getCursor().line);
      },
    });
    this.addCommand({ id: 'read-thread', name: THREAD, icon: 'calendar-range', callback: () => this.openThread() });
    this.addCommand({
      id: 'ask-on-a-day',
      name: ON_A_DAY,
      icon: 'calendar-clock',
      editorCallback: (editor, view) => {
        if (view instanceof MarkdownView) this.askOnADay(view, editor.getCursor().line);
      },
    });
    this.addCommand({ id: 'stop-questions', name: STOP_QUESTIONS, icon: 'circle-stop', callback: () => this.say(this.asking.stopAll()) });
    this.addCommand({
      id: 'leave-place',
      name: LEAVE,
      icon: 'bookmark',
      editorCallback: (editor, view) => {
        if (view instanceof MarkdownView) this.run(() => this.leavePlace(view, editor.getCursor().line));
      },
    });
    this.addCommand({
      id: 'leave-place-in-words',
      name: LEAVE_WORDS,
      icon: 'bookmark-plus',
      editorCallback: (editor, view) => {
        if (view instanceof MarkdownView) this.leavePlaceInWords(view, editor.getCursor().line);
      },
    });
    this.addCommand({ id: 'return-to-place', name: RETURN, icon: 'bookmark-check', callback: () => this.run(() => this.askForPlace()) });
    this.addCommand({ id: 'set-up', name: SET_UP, callback: () => this.openSetup() });
    this.addCommand({ id: 'install-starter-bank', name: INSTALL, callback: () => this.installStarterBank() });
    this.addCommand({
      id: 'update-starter-bank',
      name: UPDATE,
      callback: () => this.run(() => offerBankUpdate(this.app, this.settings.bankFolder, STARTER_BANK, { quiet: false })),
    });
    this.addCommand({ id: 'graduate-threads', name: GRADUATE, callback: () => this.run(() => this.graduateThreads()) });
    this.addCommand({ id: 'take-back-graduation', name: TAKE_BACK, icon: 'undo-2', callback: () => this.run(() => this.takeBackGraduation()) });
    this.addCommand({ id: 'bank-doctor', name: DOCTOR, callback: () => this.run(() => this.doctor()) });
    this.addCommand({
      id: 'ask-about-selection',
      name: ASK_SELECTION,
      editorCallback: (editor, view) => {
        if (view instanceof MarkdownView) {
          this.run(() => this.askAboutSelection(view, editor.getSelection(), editor.getCursor('from').line));
        }
      },
    });
    // Everything the plugin does, on the editor's own context menu. The editor
    // is read HERE, while it still holds what was right-clicked: by the time
    // an item is clicked the menu has the focus.
    this.registerEvent(
      this.app.workspace.on('editor-menu', (menu, editor, view) => {
        if (!(view instanceof MarkdownView)) return;
        const selected = editor.getSelection();
        const from = editor.getCursor('from').line;
        const at = editor.getCursor().line;
        const actions: MenuAction[] = [{ title: DRAW, icon: 'shuffle', run: () => this.run(() => this.drawQuestion()) }];
        if (selected.trim()) actions.push({ title: ASK_SELECTION, icon: 'message-circle-question', run: () => this.run(() => this.askAboutSelection(view, selected, from)) });
        const file = view.file;
        if (isSitting(file, this.settings.sittingsFolder)) {
          const picked = { file, line: at, document: editor.getValue() };
          const kept = this.interview.keptAt(picked);
          const request = this.asking.at(picked);
          const making = !!request?.job;
          actions.push(
            ...answerActions(
              kept,
              this.model.available,
              () => this.run(() => this.finishUnderCursor(view, at)),
              () => this.run(() => this.markUnderCursor(view, at)),
              request && (making || request.questions.length > 0)
                ? { making, act: () => { if (making) this.say(this.asking.stop(request)); else this.run(() => this.asking.show(request)); } }
                : null,
            ),
          );
          // In today's note the answer is there to go on in.
          if (!isTodaysNote(this.app, file, this.settings.sittingsFolder, new Date()) && this.interview.hasAnswerAt(picked)) actions.push({ title: ANSWER_AGAIN, icon: 'repeat-2', run: () => this.answerAgain(view, at) });
          if (this.interview.hasQuestionAt(picked)) actions.push({ title: THREAD, icon: 'calendar-range', run: () => this.openThread(at) });
          if (this.interview.hasOpenAt(picked)) actions.push({ title: ON_A_DAY, icon: 'calendar-clock', run: () => this.askOnADay(view, at) });
          actions.push({ title: GRADUATE, icon: 'sprout', run: () => this.run(() => this.graduateThreads()) });
        }
        if (this.asking.requests.list().length) actions.push({ title: SHOW_QUESTIONS, icon: 'messages-square', run: () => this.run(() => this.asking.open()) });
        if (file && canTakeBack(this.app, file)) actions.push({ title: TAKE_BACK, icon: 'undo-2', run: () => this.run(() => this.takeBackGraduation()) });
        actions.push(
          { title: LEAVE, icon: 'bookmark', run: () => this.run(() => this.leavePlace(view, at)) },
          { title: LEAVE_WORDS, icon: 'bookmark-plus', run: () => this.leavePlaceInWords(view, at) },
        );
        addMenuActions(menu, actions, Platform.isMobile);
      }),
    );
    const settingsTab = new KeepWritingSettingTab(this.app, this);
    this.addSettingTab(settingsTab);
    keepFoldersFresh(this.app, settingsTab, (ref) => this.registerEvent(ref));
    keepBanksFresh(this.app, this, settingsTab, (ref) => this.registerEvent(ref));
  }

  // -------------------------------------------------------------------------
  // The starter Bank

  /**
   * First run: setup, once. It replaced a single offer to fill the bank on
   * 2026-09-30 — the bank was the one thing first run asked about, and the
   * daily notes folder, the owner's old writing and the AI server were left
   * to fail quietly. Either answer records that it was offered; the command
   * stays in the palette.
   *
   * It waits for the metadata cache to finish indexing: setup counts each
   * folder's paragraphs from it, and a half-built cache would make years of
   * writing look like none.
   */
  private offerSetup(): void {
    if (this.settings.starterOffered) return;
    const { metadataCache } = this.app;
    const ref = metadataCache.on('resolved', () => {
      metadataCache.offref(ref);
      if (!this.unloaded && !this.settings.starterOffered) this.openSetup();
    });
    this.registerEvent(ref);
  }

  private openSetup(): void {
    new SetupModal(this.app, this, () => this.run(() => this.drawQuestion())).open();
  }

  /**
   * A release that ships new questions offers them to the banks the owner
   * already has, once per version: marked offered before it is shown, so an
   * answer of either kind, or none, is the end of it until the next version.
   * Quiet when nothing installed is missing anything, which is every load of
   * a version that shipped no new questions.
   */
  private async offerNewQuestions(): Promise<void> {
    const version = this.manifest.version;
    if (this.settings.updateOfferedFor === version) return;
    this.settings.updateOfferedFor = version;
    await this.saveSettings();
    await offerBankUpdate(this.app, this.settings.bankFolder, STARTER_BANK, { quiet: true });
  }

  /** Let the owner choose which shipped question notes to add. */
  private installStarterBank(): void {
    new BankInstallModal(this.app, this.settings.bankFolder, () => {}).open();
  }

  // -------------------------------------------------------------------------
  // The commands

  /**
   * Draw several sources and let the owner pick one. A Bank question becomes
   * an Ask at once; a paragraph goes to bonsai first, and its questions are the
   * second chooser.
   */
  private async drawQuestion(): Promise<void> {
    const sitting = await this.openSitting();
    this.placeNotice.hide();
    const { drawn, back, jars, target, place } = await this.interview.draw(sitting);
    if (this.unloaded) return;
    // An empty draw still offers Ask my own: that is when the owner needs it most.
    if (drawn.length === 0 && !place && !back) new Notice(emptyDrawLine(jars, target, this.settings.writingFolders, this.settings.bankFolder));
    const where = target ? `only ${target}` : jarsLine(jars);
    // A place with nothing to ask about is gone to, not asked about.
    const only = place && !drawn[0]?.pickUp ? [placeChoice(place)] : [];
    const own = drawn.map((d) => drawnChoice(d, place));
    // The place comes first: it is where the owner stopped.
    const first = [...only, ...(drawn[0]?.pickUp ? own.splice(0, 1) : [])];
    const rows: Choice<Drawn | Found | DueAsk | typeof OWN | typeof READ | typeof LEFT>[] = [...first, ...(back ? [backChoice(back)] : []), ...own, OWN_ROW, READ_ROW, LEFT_ROW];
    choose(this.app, rows, where, (pick) => {
      if (pick === OWN) {
        this.run(() => this.askOwn(sitting));
        return;
      }
      if (pick === READ) {
        this.openReadAgain();
        return;
      }
      if (pick === LEFT) {
        this.openLeftOpen();
        return;
      }
      if ('place' in pick) {
        this.into(() => this.returnTo(pick, sitting));
        return;
      }
      if ('sourceRef' in pick) {
        this.into(async () => {
          const here = await this.interview.askBack(sitting, pick);
          if (here) await this.moveCursor(sitting, (text) => answerCursor(text, here));
        });
        return;
      }
      const source = pick.source;
      if (source.kind === 'question') this.into(() => this.interview.accept(sitting, pick));
      // The draw chose it, not the owner: an Invitation, aimed at their
      // present. Except the pick-up, which the owner chose at the end of an
      // earlier Sitting — that one is interviewed, and reads in place.
      else this.asking.paragraph(sitting, source, pick.pickUp ? 'pointed' : 'picked', pick.pickUp ? place : null);
    });
  }

  /** The questions left open. One list at a time: a second press of the command is the same press. */
  private leftOpen: LeftOpenModal | null = null;

  private openLeftOpen(): void {
    if (this.unloaded || this.leftOpen?.isShowing) return;
    const { sittingsFolder, bankFolder } = this.settings;
    this.leftOpen = new LeftOpenModal(this.app, { sittingsFolder, bankFolder }, {
      refuses: (ask) => this.interview.refusesAnswer(ask),
      answer: (ask) => {
        this.into(async () => {
          await this.showForWriting(ask.file);
          if (!(await this.moveCursor(ask.file, (text) => answerCursor(text, ask)))) this.say(`The question is not in ${ask.file.basename} any more.`);
        }, () => ask.file);
      },
      letGo: (ask) => this.inTurn(() => this.interview.letGo(ask)),
      putBack: (ask) => this.inTurn(() => this.interview.putBack(ask)),
      draw: () => this.run(() => this.drawQuestion()),
    });
    this.leftOpen.open();
  }

  /** Questions from the old daily notes. One list at a time too. */
  private ownQuestions: OwnQuestionsModal | null = null;

  private openOwnQuestions(): void {
    if (this.unloaded || this.ownQuestions?.isShowing) return;
    this.ownQuestions = new OwnQuestionsModal(this.app, `${this.settings.bankFolder}/${CUSTOM_BANK}`, {
      rules: async () => {
        // One that was refused on another device can have come since this one started.
        this.settings.refusedQuestions = [...new Set([...this.settings.refusedQuestions, ...refusedIn(await this.loadData())])];
        return this.interview.ownQuestionRules();
      },
      refuses: (found) => this.interview.refusesQuestion(found),
      ask: (found) => {
        let into: TFile | null = null;
        this.into(async () => {
          into = await this.openToday();
          await this.showForWriting(into);
          await this.interview.askQuestion(into, found);
        }, () => into);
      },
      keep: (found) => this.interview.keepQuestion(found),
      unkeep: (found) => this.interview.unkeepQuestion(found),
      refuse: (found, isRefused) => this.refuseQuestion(found.id, isRefused),
      draw: () => this.run(() => this.drawQuestion()),
    });
    this.ownQuestions.open();
  }

  /** What was refused on another device since this one started is in the file, and stays refused. */
  private async refuseQuestion(id: string, isRefused: boolean): Promise<void> {
    const refused = new Set([...this.settings.refusedQuestions, ...refusedIn(await this.loadData())]);
    if (isRefused) refused.add(id);
    else refused.delete(id);
    const before = this.settings.refusedQuestions;
    this.settings.refusedQuestions = [...refused];
    try {
      await this.persistSettings();
    } catch (e) {
      this.settings.refusedQuestions = before;
      throw e;
    }
  }

  /** An old text to read. One page at a time, as with the list above. */
  private reading: ReadAgainModal | null = null;
  /** The texts that were shown since Obsidian was opened. It is written nowhere. */
  private readonly read = new Set<string>();

  private openReadAgain(leftAt: LeftAt | null = null): void {
    if (this.unloaded || this.reading?.isShowing) return;
    /** Open the Sitting, then do this in it. When it cannot be done, the page comes back with what was typed. */
    const writeIn = (text: OldText, asked: string, act: (sitting: TFile) => Promise<boolean> | boolean, open = () => this.openSitting()): void => {
      let into: TFile | null = null;
      this.into(async () => {
        let done = false;
        try {
          into = await open();
          done = await act(into);
        } finally {
          if (!done) this.openReadAgain({ text, asked });
        }
      }, () => into);
    };
    this.reading = new ReadAgainModal(this.app, {
      next: async (now) => {
        const { writingFolders, sittingsFolder, bankFolder } = this.settings;
        const text = await oldText(this.app, { writingFolders, sittingsFolder, bankFolder }, this.read, now?.paragraph.key);
        if (text) this.read.add(text.paragraph.key);
        return text;
      },
      refuses: (text) => this.interview.refusesText(text),
      write: (text, asked) => writeIn(text, asked, async (sitting) => {
        // In reading view there is no cursor to write at.
        await this.showForWriting(sitting);
        return this.interview.writeAbout(sitting, text, asked);
      }),
      // They pointed at this one: they read it, and stayed with it.
      model: this.model.available ? (text) => writeIn(text, '', (sitting) => {
        this.asking.paragraph(sitting, text.paragraph, 'pointed');
        return true;
      }) : null,
      open: (text) => this.into(() => this.openAt(text.paragraph.file.path, text.paragraph.line)),
      again: (text) => {
        let again: Again | null = null;
        writeIn(text, '', async (sitting) => again !== null && this.askAgain(sitting, again), async () => {
          again = await this.interview.againFromText(text);
          return this.openToday();
        });
      },
      draw: () => this.run(() => this.drawQuestion()),
    }, leftAt);
    this.reading.open();
  }

  /** Ask my own: the shelf, searched; a pick or a new question goes back to the Interview. */
  private async askOwn(sitting: TFile): Promise<void> {
    const shelf = await this.interview.shelf(sitting);
    if (this.unloaded) return;
    const skipped = skippedLines(this.app, this.settings.bankFolder);
    if (skipped) new Notice(`${skipped} bank line${skipped === 1 ? ' has' : 's have'} no id and cannot be found. Run "${DOCTOR}".`);
    new AskOwnModal(this.app, shelf, `${this.settings.bankFolder}/${CUSTOM_BANK}`, (pick) => {
      if (pick.kind === 'notes') this.openOwnQuestions();
      else if (pick.kind === 'shelf') this.into(() => this.interview.askShelved(sitting, pick.question));
      else if (pick.kind === 'new') this.into(() => this.interview.askOwn(sitting, pick.words));
      else new DayModal(this.app, pick.words, dayStamp(new Date()), null, (day) => this.run(() => this.interview.askOwn(sitting, pick.words, day))).open();
    }).open();
  }

  /**
   * The Doctor: repair what has one right answer, say what was written, and
   * list what is left. Picking a row opens the note where it is.
   */
  private async doctor(): Promise<void> {
    const report = await runDoctor(this.app, this.settings.bankFolder, this.settings.bankWeights);
    if (this.unloaded) return;
    new Notice(doctorLine(report));
    if (report.needs.length === 0) return;
    const rows: Choice<Finding>[] = report.needs.map((n) => ({ value: n, title: n.why, note: [n.path, n.text].filter(Boolean).join(' · ') }));
    choose(this.app, rows, 'What the question banks need from you', (finding) => this.into(() => this.openAt(finding.path, finding.line)));
  }

  private async openAt(path: string, line: number): Promise<void> {
    const file = this.app.vault.getFileByPath(path);
    if (!file) return;
    await this.app.workspace.getLeaf(false).openFile(file);
    await this.placeCursor(file, () => line);
  }

  // -------------------------------------------------------------------------
  // Answering a question again

  /**
   * The question of the answer the cursor is in, asked again in today's note. The note and the line are read at the press: a
   * moment later today's note is in front.
   */
  private answerAgain(view: MarkdownView, line: number): void {
    const file = view.file;
    if (!file) return;
    const picked = { file, line, document: view.editor.getValue() };
    this.into(() => this.inTurn(async () => {
      const again = await this.interview.againFrom(picked);
      if (!this.unloaded) await this.askAgain(await this.openToday(), again);
    }));
  }

  /** A thread to read. One page at a time, as with an old text. */
  private thread: ThreadPageModal | null = null;

  /** In reading view there is no cursor: then the page asks which question. The note is read at the press. */
  private openThread(at?: number): void {
    if (this.unloaded || this.thread?.isShowing) return;
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    const file = view?.file;
    if (!view || !file) {
      this.say('Open a note first: a daily note with a question in it, or a question bank.');
      return;
    }
    const document = view.getViewData();
    const cursor = at ?? (view.getMode() === 'source' ? view.editor.getCursor().line : -1);
    const picked = (line: number | null): Picked => ({ file, document, line: line ?? cursor });
    this.thread = new ThreadPageModal(this.app, {
      read: (line, isOver, waits) => this.interview.acrossDays(picked(line), isOver, waits),
      questions: (isOver, waits) => this.interview.questionsHere(picked(null), isOver, waits),
      open: (entry) => this.into(() => this.openEntry(entry)),
      again: async (entry) => {
        const again = await this.interview.againFromEntry(entry);
        return () => this.into(() => this.inTurn(async () => { await this.askAgain(await this.openToday(), again); }));
      },
    });
    this.thread.open();
  }

  private async openEntry(entry: ThreadEntry): Promise<void> {
    const file = entry.file && this.app.vault.getFileByPath(entry.file.path);
    if (!file) throw new Refused(`${entry.name} is gone.`);
    const line = lineOf(await textNow(this.app, file), entry);
    // The line is for reading view, where no cursor is.
    await this.app.workspace.getLeaf(false).openFile(file, line === null ? {} : { eState: { line } });
    await this.placeCursor(file, (text) => lineOf(text, entry) ?? 0);
    if (line === null) this.say(`The question is not in ${file.basename} any more.`);
  }

  /** Give the question at the cursor another day, or none. The note and the line are read at the press. */
  private askOnADay(view: MarkdownView, line: number): void {
    this.run(async () => {
      const { file } = view;
      if (!file) return;
      const ask = this.interview.openAt({ file, line, document: view.editor.getValue() });
      const today = dayStamp(new Date());
      // The day of a question that came back is over.
      const set = ask.due && ask.due > today ? ask.due : null;
      new DayModal(this.app, ask.question, today, set, (day) => {
        // Typed at the end of the question while its day was written, a letter made it a question with words under it.
        this.ahead.begin();
        this.run(() => this.inTurn(() => this.interview.setDay(ask, day)).finally(() => { this.ahead.end(); }));
      }).open();
    });
  }

  private async askAgain(sitting: TFile, again: Again): Promise<boolean> {
    await this.showForWriting(sitting);
    const here = await this.interview.answerAgain(sitting, again);
    if (here) {
      await this.moveCursor(sitting, (text) => answerCursor(text, here));
      this.say(`This question is in ${sitting.basename} already. The cursor is there.`);
    } else this.say('What you wrote before is folded in the question. The old note was not changed.');
    return true;
  }

  /** Today's Sitting, whatever is in front: an answer of last year stands in a Sitting too, and that one is not to be written in. */
  private async openToday(): Promise<TFile> {
    const { sittingsFolder } = this.settings;
    const active = this.app.workspace.getActiveFile();
    if (isSitting(active, sittingsFolder) && isTodaysNote(this.app, active, sittingsFolder, new Date())) return active;
    if (!sharesDailyFolder(dailyNotesOf(this.app), sittingsFolder)) return this.interview.sitting(null);
    const today = await this.openDailyNote();
    if (isSitting(today, sittingsFolder) && today.path !== active?.path) return today;
    throw new Refused(NOT_OPENED);
  }

  /**
   * Hand the Interview the words the owner selected. Read here, where the
   * editor still holds the focus.
   */
  private async askAboutSelection(view: MarkdownView, selected: string, line: number): Promise<void> {
    const file = view.file;
    if (!file) return;
    const paragraph = this.interview.selection({ file, selected, line, document: view.editor.getValue() });
    if (!paragraph) return;
    // The owner went and pointed at this: interview it.
    this.asking.paragraph(await this.interview.sitting(file), paragraph, 'pointed');
  }

  /**
   * Keep the answer the cursor is in, and stop. Finishing wins over a
   * Follow-up on the same answer, being kept or being made. What is made for
   * another answer goes on: its owner is writing meanwhile, which is the point.
   */
  private async finishUnderCursor(view: MarkdownView, line: number): Promise<void> {
    const file = view.file;
    if (!file) return;
    const document = view.editor.getValue();
    const picked = pickAnswer(file.path, document, line);
    const before = this.beingKept(picked);
    if (before) {
      // Still being kept: that says so by itself, and nothing is asked after it.
      before.followUp = false;
      return;
    }
    const request = this.asking.at({ file, line, document });
    const stopped = request?.job ? this.asking.stop(request) : null;
    if (stopped && this.interview.keptAt({ file, line, document })) {
      this.say(`Your answer is kept. ${stopped}`);
      return;
    }
    await this.keep({ picked, followUp: false }, () => this.interview.finish({ file, line, document }));
  }

  /** The keeping under way that is about this answer. */
  private beingKept(picked: PickedAnswer | null): Keeping | null {
    if (!picked) return null;
    return [...this.under].find((k) => k.picked && sameAnswer(k.picked, picked)) ?? null;
  }

  private async keep<T>(keeping: Keeping, job: () => Promise<T>): Promise<T> {
    this.under.add(keeping);
    try {
      return await this.inTurn(job);
    } finally {
      this.under.delete(keeping);
    }
  }

  /**
   * One answer is kept at a time: each keeping writes the note, and the next
   * must read what it wrote.
   */
  private async inTurn<T>(job: () => Promise<T>): Promise<T> {
    const before = this.keeping;
    let done = (): void => {};
    this.keeping = new Promise<void>((resolve) => { done = resolve; });
    await before;
    try {
      return await job();
    } finally {
      done();
    }
  }

  /**
   * Keep the answer the cursor is in, then ask for questions that follow from
   * it. The note and the line are read here, while the editor still holds
   * focus. What comes of it is asking.ts's: this ends when the answer is kept.
   *
   * Run it again on the same answer to see what came, or, when nothing waits,
   * to ask for another Follow-up: marking an answer twice writes nothing.
   */
  private async markUnderCursor(view: MarkdownView, line: number): Promise<void> {
    const file = view.file;
    if (!file) return;
    const document = view.editor.getValue();
    const picked = pickAnswer(file.path, document, line);
    // Asked for already: the same press.
    if (this.beingKept(picked)) return;
    const had = this.asking.at({ file, line, document });
    const keeping: Keeping = { picked, followUp: true };
    const answer = await this.keep(keeping, () => this.interview.mark({ file, line, document }));
    if (answer && !this.unloaded && keeping.followUp) this.asking.followUp(answer, picked?.text ?? '', had);
  }

  // -------------------------------------------------------------------------
  // The place to return to

  /** Leave the place the cursor is at, with one press. It waits for an answer still being kept. */
  private async leavePlace(view: MarkdownView, line: number): Promise<void> {
    const file = view.file;
    if (!file) return;
    const document = view.editor.getValue();
    const { said } = await this.inTurn(() => this.interview.leave({ file, line, document }, null));
    this.say(said);
  }

  private leavePlaceInWords(view: MarkdownView, line: number): void {
    const file = view.file;
    if (!file) return;
    const document = view.editor.getValue();
    new LeaveModal(
      this.app,
      spotAt(document, line)?.excerpt ?? '',
      this.placeDraft,
      async (words) => {
        const result = await this.inTurn(() => this.interview.leave({ file, line, document }, words));
        if (result.left) this.say(result.said);
        return result;
      },
      (draft) => { this.placeDraft = draft; },
    ).open();
  }

  /** The place, asked for: any that waits, however long ago or lately it was left. */
  private async askForPlace(): Promise<void> {
    const sitting = this.app.workspace.getActiveFile();
    const found = await this.interview.waiting(sitting);
    if (this.unloaded) return;
    this.placeNotice.hide();
    if (!found) {
      this.say(`No place is waiting. Leave one with “${LEAVE}”.`);
      return;
    }
    new PlaceModal(this.app, found, this.placeActions(found, sitting)).open();
  }

  private placeActions(found: Found, sitting: TFile | null) {
    return {
      go: () => this.into(() => this.returnTo(found, sitting)),
      drop: () => this.run(async () => {
        const now = await this.stillWaiting(found, sitting);
        if (now) await this.interview.drop(now);
      }),
    };
  }

  /** The offer can stand for hours. The place is looked for again: another device can have taken it, or moved its note. */
  private async stillWaiting(found: Found, sitting: TFile | null): Promise<Found | null> {
    const now = await this.interview.waiting(sitting);
    if (now?.place.left === found.place.left) return now;
    this.say('This place does not wait any more. It was taken or dropped, its note is gone, or a newer place was left.');
    return null;
  }

  private async returnTo(found: Found, sitting: TFile | null): Promise<void> {
    const now = await this.stillWaiting(found, sitting);
    if (!now) return;
    const { place, file } = now;
    await this.interview.take(now);
    await this.showForWriting(file);
    await this.moveCursor(file, (text) => cursorAt(text, now.there ? place : NOWHERE));
    // The offer that held their words has closed, and they are what to write from.
    if (place.words || !now.there) new Notice(`You left: “${now.says}”`, WORDS_MS);
  }

  /**
   * The pane that has the note open, and else this one. A second pane on a note is merged with the first by guesswork while
   * the owner types: on a slow computer, words came twice (9 of 50, 2026-12-23).
   */
  private async showForWriting(file: TFile): Promise<void> {
    const { workspace } = this.app;
    const shows = (leaf: WorkspaceLeaf | null | undefined): boolean => leaf?.getViewState().state?.file === file.path;
    const active = workspace.getActiveViewOfType(MarkdownView)?.leaf;
    const open = active && shows(active) ? active : workspace.getLeavesOfType('markdown').find(shows);
    if (!open) {
      await workspace.getLeaf(false).openFile(file, { state: { mode: 'source' } });
      this.ahead.reached(file);
      return;
    }
    const state = open.getViewState();
    if (state.state?.mode !== 'source') await open.setViewState({ ...state, state: { ...state.state, mode: 'source' } });
    await workspace.revealLeaf(open);
    workspace.setActiveLeaf(open, { focus: true });
    this.ahead.reached(file);
  }

  /**
   * Offer the place at a return: today's note is opened, the owner comes back
   * to it, or a sync brings a place while it is open. Never while they write:
   * a save of their own words is a change of the note too, and half an hour
   * into a sitting it brought up the place left at its start (2026-12-22). Only
   * the note that changed is looked at, so writing costs nothing.
   */
  private offerPlaceWhenDue(): void {
    this.placeNotice = new PlaceNotice(this.app);
    this.register(() => this.placeNotice.hide());
    const { workspace, metadataCache } = this.app;
    const due = (): void => this.run(() => this.offerPlace());
    workspace.onLayoutReady(() => {
      this.registerEvent(workspace.on('file-open', (file) => {
        this.placeNotice.hide();
        if (file) due();
      }));
      this.registerEvent(metadataCache.on('changed', (_file, _text, cache) => {
        if (cache.frontmatter?.[RETURN_TO] !== undefined) due();
      }));
      // At startup the index is read after the layout.
      const first = metadataCache.on('resolved', () => {
        metadataCache.offref(first);
        due();
      });
      this.registerEvent(first);
      due();
    });
    const watch = (win: Window): void => {
      this.registerDomEvent(win, 'focus', due);
      // Away from the desk with the note in front: the first move of the hand is the return.
      this.registerDomEvent(win.document, 'pointermove', () => { if (this.typing.back()) due(); }, { passive: true });
      this.registerDomEvent(win.document, 'visibilitychange', due);
      this.registerDomEvent(win.document, 'beforeinput', (e) => {
        const at = e.target as Node | null;
        // The text, a property or the title of a note, or the words for a place. Not a search, or the name of a note to open.
        if (!at?.instanceOf(HTMLElement) || !at.closest('.workspace-leaf-content[data-type="markdown"], .kw-leave')) return;
        const file = workspace.activeEditor?.file;
        if (file) this.typing.in(file.path);
        // They have begun without it.
        this.placeNotice.hide();
      });
    };
    watch(workspace.containerEl.win);
    this.registerEvent(this.app.vault.on('rename', (file, from) => this.typing.renamed(from, file.path)));
    this.registerEvent(workspace.on('window-open', (_, win) => watch(win)));
  }

  private async offerPlace(): Promise<void> {
    const now = new Date();
    const here = (): TFile | null => {
      const file = this.app.workspace.getActiveFile();
      return isTodaysNote(this.app, file, this.settings.sittingsFolder, now) ? file : null;
    };
    const sitting = here();
    if (!sitting || activeDocument.hidden) return;
    const found = await this.interview.offeredPlace(sitting);
    if (!found || this.unloaded || here()?.path !== sitting.path || !this.placeNotice.allows(found.place.left, now)) return;
    if (this.typing.goesOn([sitting.path, found.place.holder.path])) return;
    // On a phone one notice stands in front of the next.
    this.said?.hide();
    this.placeNotice.show(found, this.placeActions(found, sitting));
  }

  /**
   * Graduate threads of the Sitting the owner is looking at. The note is read
   * here, before the form opens; everything the form offers and every write
   * is the Interview's.
   */
  private async graduateThreads(): Promise<void> {
    const sitting = this.app.workspace.getActiveFile();
    if (!sitting || !isSitting(sitting, this.settings.sittingsFolder)) {
      new Notice('Open a daily note to graduate its threads.');
      return;
    }
    let graduation;
    try {
      graduation = await this.interview.graduation(sitting);
    } catch (e) {
      new Notice(refusalLine(e));
      return;
    }
    if (this.unloaded) return;
    const snapshot = graduation.snapshot;
    new GraduateModal(this.app, {
      graduation,
      dayName: sittingName(sitting.basename).called,
      modelAvailable: this.model.available,
      summarize: (thread) => this.interview.summarize(snapshot, thread),
      suggestHeadings: (thread) => this.interview.suggestHeadings(snapshot, thread),
      graduate: async (choices) => {
        const { pieces, canGoBack, unlinked } = await this.interview.graduate(sitting, snapshot, choices);
        const failed = unlinked.length ? ` Links in ${unlinked.join(', ')} could not be saved, and still name the daily note.` : '';
        const stays = pieces.filter((p) => !canGoBack.includes(p)).map((p) => p.basename).join(', ');
        const never = stays && ` No answer in ${stays} can carry a block id, so that cannot be taken back.`;
        sayGraduated(`Graduated to ${pieces.map((f) => f.basename).join(', ')}.${failed}${never}`, canGoBack.length === 0 ? null : () => this.run(async () => {
          const made = new Set(canGoBack.map((p) => p.path));
          for (const g of await this.interview.graduatesOf(sitting)) if (g.piece && made.has(g.piece.path)) await this.takeBack(g);
        }));
        const first = pieces[0];
        if (first) await this.app.workspace.getLeaf(false).openFile(first);
      },
    }).open();
  }

  /** Take back a graduation from the note the owner is in: a piece, or the daily note it came from. */
  private async takeBackGraduation(): Promise<void> {
    if (this.takingBack) return;
    const active = this.app.workspace.getActiveFile();
    if (!active || active.extension !== 'md') throw new Refused('Open a piece, or the daily note it came from.');
    // A property that is being typed is part of the note only when its field is left. The properties are written anew, and it was gone (2026-12-23).
    const field = activeDocument.activeElement;
    if (field?.instanceOf(HTMLElement) && field.closest('.metadata-container')) field.blur();
    await settle(this.app, active);
    const found = await this.interview.graduatesOf(active);
    if (this.unloaded || this.takingBack) return;
    const [only] = found;
    if (only && found.length === 1) {
      await this.takeBack(only);
      return;
    }
    const rows: Choice<Graduate>[] = found.map((g) => ({ value: g, title: g.title, note: `${nameOf(g)} → ${g.daily.basename}` }));
    choose(this.app, rows, 'Which piece goes back?', (g) => this.run(() => this.takeBack(g)));
  }

  /** One at a time: a second press while the first is under way, or asking, is the same press. */
  private takingBack = false;

  private async takeBack(graduate: Graduate): Promise<void> {
    if (this.takingBack) return;
    this.takingBack = true;
    try {
      const wasInPiece = this.app.workspace.getActiveFile()?.path === graduate.piece?.path;
      const done = await this.interview.takeBack(graduate, (plan) => agreeToTakeBack(this.app, plan));
      if (!done || this.unloaded) return;
      this.say(done.said);
      // Someone writing in the daily note keeps their cursor.
      if (!wasInPiece) return;
      await this.showForWriting(graduate.daily);
      await this.moveCursor(graduate.daily, (text) => cursorAt(text, done.first) ?? cursorAt(text, NOWHERE));
    } finally {
      this.takingBack = false;
    }
  }

  /** Each pane that shows `from` saves it first. One of them shows `to`, unless another pane does; the rest close. */
  private async leaveNote(from: TFile, to: TFile): Promise<void> {
    const { workspace } = this.app;
    const shows = (leaf: WorkspaceLeaf, file: TFile): boolean => leaf.getViewState().state?.file === file.path;
    await saveEditors(this.app, from);
    const active = workspace.getActiveViewOfType(MarkdownView)?.leaf;
    const leaves = workspace.getLeavesOfType('markdown').filter((leaf) => shows(leaf, from)).sort((a, b) => Number(b === active) - Number(a === active));
    let shown = workspace.getLeavesOfType('markdown').some((leaf) => shows(leaf, to));
    // At its end: a key pressed now, on its way to `from`, must not go into the properties at the top.
    const other = openView(this.app, to);
    if (other?.getMode() === 'source' && active && shows(active, from)) other.editor.setCursor(other.editor.lastLine());
    for (const leaf of leaves) {
      if (shown) leaf.detach();
      else await leaf.openFile(to, { eState: { line: (await this.app.vault.cachedRead(to)).split('\n').length - 1 } });
      shown = true;
    }
  }

  // -------------------------------------------------------------------------

  /**
   * The Sitting the owner is in, opened and active, so the cursor can land in
   * it. Today's when they are reading something else.
   */
  private async openSitting(): Promise<TFile> {
    const active = this.app.workspace.getActiveViewOfType(MarkdownView)?.file ?? null;
    const folder = this.settings.sittingsFolder;
    const daily = dailyNotesOf(this.app);
    // Sharing the Daily notes folder, Obsidian makes today's note: its date
    // format and its template, not ours. Made by us in another format, the
    // day would have two notes.
    if (!isSitting(active, folder) && sharesDailyFolder(daily, folder)) {
      const today = await this.openDailyNote();
      if (isSitting(today, folder)) return today;
      if (daily?.format !== DAY_FORMAT) throw new Refused(NOT_OPENED);
    }
    const sitting = await this.interview.sitting(active);
    if (sitting.path !== active?.path) await this.app.workspace.getLeaf(false).openFile(sitting);
    return sitting;
  }

  /**
   * Run Obsidian's own "Open today's daily note" and hand back that note, when it is open and all of it is read: until then
   * its pane still holds the note that was there before. The command is not published API, so it is looked up; missing is
   * null and the caller decides. Until 0.16.0 whatever was in front after 3 s was taken for today's note.
   */
  private async openDailyNote(): Promise<TFile | null> {
    const commands = (this.app as { commands?: { executeCommandById?: (id: string) => boolean } }).commands;
    if (!commands?.executeCommandById) return null;
    const { sittingsFolder } = this.settings;
    const since = Date.now();
    if (!commands.executeCommandById('daily-notes')) return null;
    for (let isSaid = false; Date.now() - since < OPEN_MS;) {
      const view = this.app.workspace.getActiveViewOfType(MarkdownView);
      const file = view?.file ?? null;
      const isToday = isSitting(file, sittingsFolder) && (isNamedNow(this.app, file, sittingsFolder, Date.now()) || isTodaysNote(this.app, file, sittingsFolder, new Date()));
      if (view && isToday && (await hasLoaded(this.app, view))) {
        this.ahead.reached(file);
        return file;
      }
      if (this.unloaded) break;
      if (!isSaid && Date.now() - since > SLOW_MS) {
        isSaid = true;
        this.say('Obsidian is still opening today’s note. What you type is held until it is open.');
      }
      await new Promise((resolve) => { window.setTimeout(resolve, 15); });
    }
    throw new Refused(NOT_OPENED);
  }

  private say(message: string): void {
    this.said?.hide();
    // On a phone this one would stand behind them.
    if (Platform.isMobile) this.askingView.quiet();
    this.said = new Notice(message);
  }

  private run(job: () => Promise<unknown>): void {
    if (this.unloaded) return;
    void job().catch(error => {
      if (this.unloaded) return;
      new Notice(error instanceof Error ? error.message : String(error));
    });
  }

  /**
   * A press that leads into a note. What is typed until its cursor is there waits, and is typed there. The second click of a
   * double click would make the pane under it the active one; `file` says which one to go back to.
   */
  private into(job: () => Promise<unknown>, file: () => TFile | null = () => null): void {
    if (this.unloaded) return;
    endPress(this.app, () => {
      const to = file();
      const leaf = to && openView(this.app, to)?.leaf;
      if (leaf) this.app.workspace.setActiveLeaf(leaf, { focus: true });
    });
    this.ahead.begin();
    this.run(() => job().finally(() => { this.ahead.end(); }));
  }

  private moveCursor(file: TFile, find: (text: string) => Cursor | null): Promise<boolean> {
    return moveCursor(this.app, file, find, (view) => { this.ahead.give(view.editor, view.containerEl); });
  }

  private placeCursor(file: TFile, find: FindLine): Promise<boolean> {
    return this.moveCursor(file, (text) => {
      const line = find(text);
      return line === null ? null : { line, ch: 0 };
    });
  }

  findServers(): Promise<Probe[]> {
    return probeServers(fetcher, this.settings.baseUrl, this.settings.apiKey);
  }

  /** What the model now in use was built from, of all that says where a request goes. */
  private server = '';

  private serverNow(): string {
    const { enableModel, baseUrl, model, apiKey } = this.settings;
    return JSON.stringify([enableModel, baseUrl, model, apiKey]);
  }

  private buildModel(): Model {
    this.server = this.serverNow();
    return createModel(this.settings, (e) => console.debug('[keep-writing]', e));
  }

  /** What stands in the settings file and could not be read. */
  private unread: ReadSettings['unread'] = new Map();
  /** The whole file could not be read. It is set aside before the first save. */
  private isFileUnread = false;
  /** Where it goes. */
  private unreadCopy = '';

  async loadSettings(): Promise<void> {
    const loaded: unknown = await this.loadData();
    // No file is null. A file that is no JSON, or holds something else than settings, is not the same as none.
    this.isFileUnread = loaded === undefined || (loaded !== null && (typeof loaded !== 'object' || Array.isArray(loaded)));
    // `followUpOffer` is 0.2.9's saved offer. Kept, it would go into every later write; it is dropped instead.
    const { followUpOffer: _offer, ...data } = (loaded && !this.isFileUnread ? loaded : {}) as Record<string, unknown>;
    const { settings, unread, names } = readSettings(data);
    this.settings = settings;
    this.unread = unread;
    const secret = this.app.secretStorage.getSecret('keep-writing-api-key');
    const legacy = typeof data.apiKey === 'string' ? data.apiKey : '';
    if (!secret && legacy) this.app.secretStorage.setSecret('keep-writing-api-key', legacy);
    this.settings.apiKey = this.app.secretStorage.getSecret('keep-writing-api-key') ?? '';
    if (legacy && !secret && this.settings.apiKey !== legacy) throw new Error('API key migration failed. The existing settings were preserved.');
    // A Lens edited before the list moved into it keeps the list in front.
    // Written back only when that changed one; otherwise the version is saved
    // with the next write, and reading an old Lens again gives the same answer.
    const craft = upgradeLens(data.craftLens, REVISIT_WHERE, data.lensVersion);
    const invitation = upgradeLens(data.invitationLens, INVITATION_WHERE, data.lensVersion);
    const upgraded = craft !== data.craftLens || invitation !== data.invitationLens;
    this.settings.craftLens = readLens(craft);
    this.settings.invitationLens = readLens(invitation);
    this.settings.lensVersion = LENS_VERSION;
    if (this.isFileUnread) {
      this.unreadCopy = await freeCopy(this.app, this.dataFolder);
      new Notice(`The settings file of keep-writing could not be read, so the default settings are used. Before anything is saved, the file is kept beside it as ${this.unreadCopy}.`, WORDS_MS);
    }
    else if (names.length) new Notice(`Not readable in the settings of keep-writing: ${names.join(', ')}. The default is used, and the file keeps what stands there until you change that setting.`, WORDS_MS);
    if ('apiKey' in data || upgraded) await this.persistSettings();
  }
  private get dataFolder(): string {
    return this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`;
  }

  private async persistSettings(): Promise<void> {
    if (this.isFileUnread) {
      const { adapter } = this.app.vault;
      const folder = this.dataFolder;
      // When that cannot be done, nothing is saved: it throws, and the person reads why.
      if (await adapter.exists(`${folder}/data.json`)) await adapter.write(`${folder}/${this.unreadCopy}`, await adapter.read(`${folder}/data.json`));
      this.isFileUnread = false;
    }
    await this.saveData(settingsToSave(this.settings, this.unread));
  }
  async saveSettings(): Promise<void> {
    // Another device can have refused questions since this one started: this save must not bring them back.
    this.settings.refusedQuestions = [...new Set([...this.settings.refusedQuestions, ...refusedIn(await this.loadData())])];
    this.app.secretStorage.setSecret('keep-writing-api-key', this.settings.apiKey);
    if ((this.app.secretStorage.getSecret('keep-writing-api-key') ?? '') !== this.settings.apiKey) throw new Error('Could not save the API key to Obsidian secret storage.');
    await this.persistSettings();
    // A retry goes to the server the request began with. When that is not in settings any more, there must be none.
    if (this.server !== this.serverNow()) this.asking?.requests.interrupt(SETTINGS_CHANGED);
    this.model = this.buildModel();
  }

}

/** Pure: one drawn source as a row — what it says, and where it comes from. */
/** The Draw's fourth row (CONTEXT.md — Ask my own). Not a draw: the Bank jar picked by hand. */
const OWN = Symbol('ask my own');
const OWN_ROW: Choice<typeof OWN> = { value: OWN, title: 'Ask my own…', note: 'search every bank, also for what you answered before, or write a new question', sticky: true };

/** Then what the owner wrote, to be read and not answered. */
const READ = Symbol('read again');
const READ_ROW: Choice<typeof READ> = { value: READ, title: 'Read an old text of yours…', note: 'without its name and its date, as if somebody else had written it', sticky: true };

/** And the last: before a new question, one that was asked already. */
const LEFT = Symbol('left open');
const LEFT_ROW: Choice<typeof LEFT> = { value: LEFT, title: 'One you left open…', note: 'questions with nothing written under them, the newest first', sticky: true };

/** Pure: a place there is nothing to ask about, as a row that goes there. */
function placeChoice(place: Found): Choice<Found> {
  return { value: place, title: place.says || place.file.basename, note: `where you said to pick up · ${place.file.basename}` };
}

/** Pure: a question whose day has come. It says which day that was, and not how long ago. */
function backChoice(back: DueAsk): Choice<DueAsk> {
  return { value: back, title: back.question, note: `you wanted this one back on ${sayDay(back.due)} · from ${back.file.basename}` };
}

function drawnChoice(drawn: Drawn, place: Found | null): Choice<Drawn> {
  if (drawn.source.kind === 'question') {
    const parts = [askedIn(drawn.source) || drawn.source.register, formatRef(drawn.source.ref)];
    if (drawn.due) parts.push(`comes back on ${drawn.due} if you leave it open`);
    return { value: drawn, title: drawn.source.text, note: parts.join(' · ') };
  }
  const { text, title, meta } = drawn.source;
  const what = drawn.pickUp ? 'where you said to pick up' : 'revisit';
  const words = drawn.pickUp && place?.place.words;
  if (words) return { value: drawn, title: words, note: [what, title, ...meta, `“${place.place.excerpt}”`].join(' · ') };
  return { value: drawn, title: text.replace(/\s+/g, ' ').trim(), note: [what, title, ...meta].join(' · ') };
}

/**
 * The name under which a settings file that is no settings file is kept before it is written over: one that is free, or
 * that of a copy with the same text. A second broken file took the place of the first until 0.14.0.
 */
async function freeCopy({ vault: { adapter } }: App, folder: string): Promise<string> {
  const text = await adapter.read(`${folder}/data.json`).catch(() => null);
  for (let n = 1; ; n++) {
    const name = `data-unreadable${n > 1 ? `-${n}` : ''}.json`;
    if (!(await adapter.exists(`${folder}/${name}`)) || (await adapter.read(`${folder}/${name}`).catch(() => null)) === text) return name;
  }
}

/** Long enough to read a few sentences of one's own. */
const WORDS_MS = 12_000;

/** Longest wait for an open editor to show what was just written to its note. */
const CATCH_UP_MS = 1500;

/**
 * Put the cursor where `find` says. Obsidian writes a note first and shows it
 * in the editor a moment later: a cursor placed in between landed on the new
 * question's own line, and what was typed broke the callout. False when the
 * owner is looking at something else, so the caller can say where it went.
 */
async function moveCursor(app: App, file: TFile, find: (text: string) => Cursor | null, placed: (view: MarkdownView) => void): Promise<boolean> {
  const until = Date.now() + CATCH_UP_MS;
  for (;;) {
    const view = app.workspace.getActiveViewOfType(MarkdownView);
    // Reading view has no cursor, and its editor does not follow the file: waiting for it was 1.5 s without a sign.
    if (view?.file?.path !== file.path || view.getMode() !== 'source') return false;
    // A pane that is still being filled has the name of this note and the words of another.
    const at = (await hasLoaded(app, view)) && view.file === file ? find(view.editor.getValue()) : null;
    if (at) {
      const { room } = at;
      if (room) view.editor.replaceRange('\n'.repeat(room.lines), { line: room.line, ch: view.editor.getLine(room.line).length });
      view.editor.setCursor(at);
      view.editor.scrollIntoView({ from: at, to: at }, true);
      view.editor.focus();
      placed(view);
      await keepFocus(view);
      return true;
    }
    if (Date.now() >= until) return false;
    await new Promise((resolve) => { window.setTimeout(resolve, 15); });
  }
}

/** Tries, a moment apart, to see whether the focus stayed. */
const FOCUS_TRIES = 5;
const FOCUS_MS = 30;

/**
 * A note opened with its cursor in a table gives the focus to a cell. The cell
 * goes away when the cursor leaves the table, and `editor.focus()` still means
 * that cell (Obsidian 1.13.3, `activeCM`): what was typed then went nowhere. So
 * when nothing has the focus, the text itself gets it.
 */
async function keepFocus(view: MarkdownView): Promise<void> {
  const { ownerDocument } = view.containerEl;
  for (let i = 0; i < FOCUS_TRIES; i++) {
    await new Promise((resolve) => { window.setTimeout(resolve, FOCUS_MS); });
    if (ownerDocument.activeElement === ownerDocument.body) view.contentEl.querySelector<HTMLElement>('.cm-content')?.focus();
  }
}

/** How long a note may take to open, from a disk that wakes up or a folder in a cloud, and when to say that it does. */
const OPEN_MS = 25_000;
const SLOW_MS = 2500;
const NOT_OPENED = 'Obsidian did not open today’s daily note. Open it, then try again.';

/** A place with no paragraph, or whose paragraph is gone: the end of the note. */
const NOWHERE = { id: null, excerpt: '' };

/** Longest wait for Obsidian to read a saved note back. Past it, what is there is checked as it stands. */
const SETTLE_MS = 2000;

/**
 * Save a note whose editor is ahead of the vault, and wait for the metadata
 * cache to hold the saved text: an answer is found in both, and they must
 * agree. Nothing to save is no wait at all.
 */
async function settle(app: App, file: TFile): Promise<void> {
  const view = openView(app, file);
  if (!view) return;
  const plain = (text: string): string => text.replace(/\r\n/g, '\n');
  if (plain(view.getViewData()) === plain(await app.vault.cachedRead(file))) return;
  const { metadataCache } = app;
  let done = (): void => {};
  const indexed = new Promise<void>((resolve) => { done = resolve; });
  const ref = metadataCache.on('changed', (f) => { if (f.path === file.path) done(); });
  const timer = window.setTimeout(done, SETTLE_MS);
  try {
    await saveEditors(app, file);
    await indexed;
  } finally {
    window.clearTimeout(timer);
    metadataCache.offref(ref);
  }
}
