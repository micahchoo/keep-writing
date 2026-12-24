// Questions that are asked for, and all that a person does before they come, in any order, against a model of what must
// be true. The model knows nothing of the plugin's code: it reads notes by the marks this test put into them, and the
// wire by what was sent. KW_RUNS and KW_SEED for more: KW_RUNS=20000 KW_SEED=7 bun test asking-random
import { expect, spyOn, test } from 'bun:test';
import * as obsidian from 'obsidian';
import type { TFile } from 'obsidian';
import { EditorState } from '@codemirror/state';
import { endsKeptAnswer } from '../src/asks';
import { idStays } from '../src/id-stays';
import { fakeVault, mulberry32 } from './fake-vault';
import { desk } from './desk';
import type { Shown } from './desk';

const RUNS = Number(process.env['KW_RUNS'] ?? 150);
const SEED = Number(process.env['KW_SEED'] ?? 1);
const STEPS = 28;

interface Call { answer: string; body: string; reply: (r: { status: number; text: string }) => void; fail: (e: Error) => void; of: Want | null; open: boolean; stopped: boolean }
/** What must be so of one request. `try` counts the exchanges of the try under way: two, and two more without the question. */
interface Want { slot: Slot; id: string; state: 'line' | 'out' | 'rest'; try: number; questions: string[]; shown: string[]; read: string | null; none: '' | 'gone' | 'nothing' | 'failed' | 'late' | 'settings'; pressed: number; since: number }
/** For all the requests of one try together. */
const WAIT = 20 * 60_000;
interface Slot { note: string; name: string }

const flush = async (): Promise<void> => { for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r)); };
const NAMES = ['alpha', 'bravo', 'carol', 'delta'];
const DAY = ['Sittings/2026-01-05.md', 'Sittings/2026-01-06.md'];

/** The lines of one answer as they stand in a note: from below its question to the next question or section. Null when it is not there. */
function linesOf(text: string, name: string): string[] | null {
  const lines = text.split('\n');
  let at = lines.indexOf(`> [!ask] what about ${name}?`);
  if (at < 0) return null;
  while (lines[at]!.startsWith('>')) at++;
  let to = at;
  while (to < lines.length && !/^(> \[!ask\]|## )/.test(lines[to]!)) to++;
  return lines.slice(at, to);
}
const wordsOf = (text: string, name: string): string | null => linesOf(text, name)?.map((l) => l.replace(/ \^[\w-]+$/, '')).join('\n').trim() ?? null;
/** The ids in it, the one of its first paragraph first: words that are put above get an id of their own at the next press. */
const idsOf = (text: string, name: string): string[] => linesOf(text, name)?.flatMap((l) => / \^([\w-]+)$/.exec(l)?.[1] ?? []) ?? [];

const SAYS = { '': /^$/, gone: /is not in .* now/, nothing: /no usable question|No different/, failed: /did not answer/, late: /no usable answer in 20 minutes/, settings: /settings were changed/ };

async function history(seed: number): Promise<string[]> {
  const random = mulberry32(seed);
  const pick = <T>(of: readonly T[]): T => of[Math.floor(random() * of.length)] as T;
  const log: string[] = [];
  const bad = (what: string): never => { throw new Error(`seed ${seed}: ${what}\n  ${log.join('\n  ')}`); };
  const block = (name: string, n: number): string => `> [!ask] what about ${name}?\n> from [[Bank/lab#^b${n}]]\n\n${name} was the first thing.\n`;
  const v = fakeVault({
    [DAY[0]!]: `## Asked\n\n${block('alpha', 1)}\n${block('bravo', 2)}`,
    [DAY[1]!]: `## Asked\n\n${block('carol', 1)}\n${block('delta', 2)}`,
    'Bank/lab.md': '---\nkind: bank\n---\n\n- one? ^b1\n- two? ^b2\n',
  });
  const slots: Slot[] = NAMES.map((name, i) => ({ name, note: DAY[i < 2 ? 0 : 1]! }));
  let now = 1_750_000_000_000 + seed;
  const clock = spyOn(Date, 'now').mockImplementation(() => now);
  // The short waits of keeping an answer are over at once; the long one for the server stays.
  const timer = window.setTimeout.bind(window);
  const soon = spyOn(window, 'setTimeout').mockImplementation(((f: () => void, ms: number) => timer(f, ms <= 1000 ? 0 : ms)) as typeof window.setTimeout);
  const quiet = spyOn(console, 'debug').mockImplementation(() => {});
  const calls: Call[] = [];
  const wire = spyOn(obsidian, 'requestUrl').mockImplementation(((req: { body: string }) => new Promise((reply, fail) => {
    const sent = JSON.parse(req.body) as { messages: { content: string }[] };
    const user = sent.messages[1]!.content;
    calls.push({ answer: user.slice(user.lastIndexOf('Answer:\n') + 8), body: req.body, reply: reply as Call['reply'], fail, of: null, open: true, stopped: false });
  })) as unknown as typeof obsidian.requestUrl);

  let d = desk(v);
  let wants: Want[] = [];
  let seen = 0;
  let asked = 0;
  let list: { shown: Shown; want: Want; read: string; gone: boolean } | null = null;
  const gone: Record<string, string> = {};
  const file = (path: string): TFile => v.file(path);
  const textOf = (path: string): string | null => (v.file(path) ? v.text(path) : null);
  const now1 = (w: Want): string | null => { const t = textOf(w.slot.note); return t !== null && idsOf(t, w.slot.name).includes(w.id) ? wordsOf(t, w.slot.name) : null; };
  const requestOf = (w: Want) => d.asking.requests.list()[wants.indexOf(w)]!;

  /** The next in line goes out; one whose answer is gone ends without a call. */
  const advance = (): void => {
    for (;;) {
      if (wants.some((w) => w.state === 'out')) return;
      const next = line.shift();
      if (!next) return;
      const words = now1(next);
      if (words === null) { next.state = 'rest'; next.none = 'gone'; continue; }
      next.state = 'out';
      next.try = 0;
      next.since = now;
      failed.delete(next);
      next.read ??= words;
      sending = { want: next, words };
      expectCall(next, words);
    }
  };
  let sending: { want: Want; words: string } | null = null;
  let expected: { want: Want; words: string }[] = [];
  const expectCall = (want: Want, words: string): void => { expected.push({ want, words }); };
  let line: Want[] = [];
  const start = (w: Want): void => { w.none = ''; w.state = 'line'; line.push(w); advance(); };
  const halt = (w: Want): void => {
    for (const c of calls) if (c.of === w) { c.of = null; c.stopped = true; }
    line = line.filter((x) => x !== w);
    w.state = 'rest';
  };
  /** Words read by the try under way: they become the read ones when it brings questions. */
  const reading = new Map<Want, string>();
  /** A try in which an exchange did not happen: when nothing comes of it, that is why. */
  const failed = new Set<Want>();

  const check = async (): Promise<void> => {
    await flush();
    const fresh = calls.slice(seen);
    seen = calls.length;
    if (fresh.length !== expected.length) bad(`${fresh.length} requests left, not ${expected.length}`);
    fresh.forEach((c, i) => {
      const { want, words } = expected[i]!;
      if (c.answer.trim() !== words) bad(`the server was sent “${c.answer}”, and the note says “${words}”`);
      c.of = want;
      reading.set(want, words);
    });
    expected = [];
    if (calls.filter((c) => c.of && c.open).length > 1) bad('two requests are out at once');
    const real = d.asking.requests.list();
    if (real.length !== wants.length) bad(`${real.length} requests are shown, not ${wants.length}`);
    real.forEach((r, i) => {
      const w = wants[i]!;
      const state = r.job ? (r.job.sent ? 'out' : 'line') : 'rest';
      if (state !== w.state) bad(`${w.slot.name} is ${state}, not ${w.state}`);
      const got = r.questions.map((q) => q.question);
      if (got.join() !== w.questions.join()) bad(`${w.slot.name} has [${got.join()}], not [${w.questions.join()}]`);
      if (!r.job && !SAYS[w.none].test(r.trouble ?? '')) bad(`${w.slot.name}: “${r.trouble}”, and that is not so`);
    });
    const out = calls.filter((c) => c.stopped && c.open).length;
    if (d.asking.requests.stillOut !== out) bad(`${d.asking.requests.stillOut} stopped ones are said to be with the server, not ${out}`);
    if (d.lists.length !== opened) bad('a list opened by itself');
  };
  let opened = 0;

  const press = (slot: Slot, how: 'mark' | 'finish') => {
    const text = v.text(slot.note);
    const at = text.split('\n').findIndex((l) => l.startsWith(`${slot.name} `));
    return d.press(how, file(slot.note), text, at);
  };
  const there = (s: Slot): boolean => { const t = textOf(s.note); return t !== null && wordsOf(t, s.name) !== null; };
  const wantOf = (s: Slot): Want | undefined => { const t = textOf(s.note); const ids = t ? idsOf(t, s.name) : []; return wants.find((w) => w.slot === s && ids.includes(w.id)); };

  const openList = async (w: Want): Promise<void> => {
    const words = now1(w);
    if (words === null) { if (d.lists.length !== opened || d.rows === 0) bad('questions about words that are gone were offered'); d.rows = 0; return; }
    opened++;
    if (d.lists.length !== opened) bad('no list opened');
    const shown = d.lists.at(-1)!;
    const says = /has changed since/.test(shown.head.join(' '));
    if (says !== (words !== w.read)) bad(`the list ${says ? 'says' : 'does not say'} that the answer changed; read “${w.read}”, now “${words}”`);
    list = { shown, want: w, read: words, gone: false };
  };

  const steps: Record<string, () => Promise<boolean | void>> = {
    async ask() {
      const slot = pick(slots.filter(there)); if (!slot) return false;
      const had = wantOf(slot);
      log.push(`follow up on ${slot.name}`);
      await press(slot, 'mark');
      await flush();
      if (had) {
        const again = now - had.pressed < 1000; had.pressed = now;
        if (again) return;
        if (had.state !== 'rest') return;
        if (had.questions.length) { await openList(had); return; }
        start(had);
        return;
      }
      const [id] = idsOf(v.text(slot.note), slot.name);
      if (!id) bad('the answer was not kept');
      const w: Want = { slot, id: id!, state: 'rest', try: 0, questions: [], shown: [], read: null, none: '', pressed: now, since: now };
      wants.push(w); start(w);
    },
    async twice() {
      const slot = pick(slots.filter(there)); if (!slot || wantOf(slot)) return false;
      log.push(`follow up on ${slot.name}, two presses at once`);
      const first = press(slot, 'mark'); now += 40; const second = press(slot, 'mark');
      await first; await second; await flush();
      const w: Want = { slot, id: idsOf(v.text(slot.note), slot.name)[0]!, state: 'rest', try: 0, questions: [], shown: [], read: null, none: '', pressed: now, since: now };
      wants.push(w); start(w);
    },
    async finish() {
      const slot = pick(slots.filter(there)); if (!slot) return false;
      const had = wantOf(slot);
      log.push(`finish ${slot.name}`);
      await press(slot, 'finish');
      if (had && had.state !== 'rest') { halt(had); if (!had.questions.length) wants = wants.filter((w) => w !== had); advance(); }
    },
    async 'finish at once'() {
      const slot = pick(slots.filter(there)); if (!slot || wantOf(slot)) return false;
      log.push(`follow up on ${slot.name}, and finish in the same moment`);
      const all = [press(slot, 'mark'), ...(random() < 0.5 ? [press(slot, 'mark')] : []), press(slot, 'finish')];
      await Promise.all(all);
    },
    async type() {
      const slot = pick(slots.filter(there)); if (!slot) return false;
      log.push(`type in ${slot.name}`);
      const word = `more${++asked}`;
      await v.app.vault.process(file(slot.note), (t) => { const lines = t.split('\n'); const at = lines.findIndex((l) => l.startsWith(`${slot.name} `)); lines.splice(at + 1, 0, '', `Then ${word}.`); return lines.join('\n'); });
    },
    /** At the end of the answer's line, in a real editor: by the End key or a click, then words, a paste or a break. */
    async 'write on'() {
      const slot = pick(slots.filter(there)); if (!slot) return false;
      const text = v.text(slot.note);
      const lines = text.split('\n');
      let at = lines.findIndex((l) => l.startsWith(`${slot.name} `));
      while (lines[at + 1]?.trim()) at++;
      const [how, event] = pick([['End', undefined], ['a click', 'select.pointer'], ['no move', 'none']] as const);
      const word = `and more${++asked}`;
      const [what, keys] = pick([['words', [...` ${word}`]], ['a paste', [` ${word}`]], ['a break', ['\n']], ['a break and words', ['\n', ...word]], ['two breaks and words', ['\n', '\n', ...word]], ['a paste of two paragraphs', [`${word}\n\nsecond`]]] as [string, string[]][]);
      log.push(`write on at the end of ${slot.name}: ${how}, ${what}`);
      const note = file(slot.note);
      let s = EditorState.create({ doc: text, extensions: idStays((e, l, id) => endsKeptAnswer(v.app, note, e.doc.toString(), l.number - 1, id)) });
      const { to, text: line } = s.doc.line(at + 1);
      const id = / \^[\w-]+$/.exec(line)?.[0] ?? '';
      s = s.update(event === 'none' ? { selection: { anchor: to - id.length } } : { selection: { anchor: to }, ...(event ? { userEvent: event } : {}) }).state;
      for (const k of keys) s = s.update({ ...s.replaceSelection(k), userEvent: what.startsWith('a paste') ? 'input.paste' : 'input.type' } as Parameters<typeof s.update>[0]).state;
      const got = s.doc.toString();
      const before = text.split('\n').slice(0, at).join('\n');
      const typed = `${line.slice(0, line.length - id.length)}${keys.join('')}`;
      const plain = (t: string): string => (id ? t.replace(id, '') : t);
      if (plain(got) !== plain(`${before}\n${typed}${text.slice(to)}`)) bad(`the words are not as they were typed: ${JSON.stringify(got)}`);
      if (id && !new RegExp(`\\${id.trim()}(\n\n|\n?$)`).test(got.replace(/\n+$/, ''))) bad(`the id is not at the end of its paragraph: ${JSON.stringify(got)}`);
      await v.app.vault.process(note, () => got);
    },
    async above() {
      const slot = pick(slots.filter(there)); if (!slot) return false;
      log.push(`lines come above ${slot.name}`);
      await v.app.vault.process(file(slot.note), (t) => t.replace('## Asked', 'A line.\n\nAnother.\n\n## Asked'));
    },
    async cut() {
      const slot = pick(slots.filter(there)); if (!slot || random() < 0.5) return false;
      log.push(`cut ${slot.name} out of its note`);
      await v.app.vault.process(file(slot.note), (t) => { const a = t.indexOf(`> [!ask] what about ${slot.name}?`); const next = t.indexOf('> [!ask]', a + 5); const part = next < 0 ? t.slice(a) : t.slice(a, next); gone[slot.name] = part; return t.replace(part, ''); });
    },
    async paste() {
      const slot = pick(slots.filter((s) => gone[s.name] && textOf(s.note) !== null && !there(s))); if (!slot) return false;
      log.push(`put ${slot.name} back`);
      const part = gone[slot.name]!; delete gone[slot.name];
      await v.app.vault.process(file(slot.note), (t) => `${t.trimEnd()}\n\n${part}`);
    },
    async 'lose the id'() {
      const slot = pick(slots.filter((s) => there(s) && idsOf(v.text(s.note), s.name).length)); if (!slot || random() < 0.6) return false;
      log.push(`delete the id of ${slot.name}`);
      await v.app.vault.process(file(slot.note), (t) => idsOf(t, slot.name).reduce((u, id) => u.replace(` ^${id}\n`, '\n'), t));
    },
    async 'words above'() {
      const slot = pick(slots.filter(there)); if (!slot || random() < 0.5) return false;
      log.push(`type above the words of ${slot.name}`);
      await v.app.vault.process(file(slot.note), (t) => t.replace(new RegExp(`^${slot.name} `, 'm'), `Before that, more${++asked}.\n\n${slot.name} `));
    },
    async 'a sync and a rename'() {
      const note = pick([...new Set(slots.map((s) => s.note))].filter((n) => v.file(n))); if (!note || random() < 0.5) return false;
      log.push(`a sync writes ${note} anew`);
      const text = v.text(note);
      await v.app.fileManager.trashFile(file(note));
      await v.app.vault.create(note, text);
      await steps['rename']!();
    },
    async 'let go'() {
      const w = pick(wants); if (!w || random() < 0.7) return false;
      log.push(`let ${w.slot.name} go (${w.state})`);
      d.asking.requests.drop(requestOf(w));
      halt(w); wants = wants.filter((x) => x !== w); advance();
    },
    async rename() {
      const note = pick([...new Set(slots.map((s) => s.note))].filter((n) => v.file(n))); if (!note) return false;
      const to = `Sittings/2026-02-${String((++asked % 28) + 1).padStart(2, '0')}${asked}.md`;
      log.push(`rename ${note} to ${to}`);
      await v.app.fileManager.renameFile(file(note), to);
      d.asking.renamed(file(to), note);
      for (const s of slots) if (s.note === note) s.note = to;
    },
    async 'delete'() {
      const note = pick([...new Set(slots.map((s) => s.note))].filter((n) => v.file(n))); if (!note || random() < 0.5) return false;
      log.push(`delete ${note}`);
      gone[note] = v.text(note);
      await v.app.fileManager.trashFile(file(note));
    },
    async restore() {
      const note = pick([...new Set(slots.map((s) => s.note))].filter((n) => !v.file(n) && gone[n])); if (!note) return false;
      log.push(`put ${note} back`);
      await v.app.vault.create(note, gone[note]!);
    },
    async reply() {
      const call = pick(calls.filter((c) => c.open)); if (!call) return false;
      call.open = false;
      let how = pick(['good', 'good', 'good', 'bad', 'decline', 'error', 'cut', 'repeat']);
      if (how === 'repeat' && !call.of?.shown.length) how = 'bad';
      log.push(`the server answers ${call.of ? call.of.slot.name : 'one that was stopped'}: ${how}`);
      const n = ++asked;
      const w = call.of;
      const questions = [`Which ${n} door was it?`, `Who shut ${n} afterwards?`];
      const say = (content: string) => call.reply({ status: 200, text: JSON.stringify({ choices: [{ message: { content } }] }) });
      if (how === 'good') say(JSON.stringify({ questions })); else if (how === 'repeat') say(JSON.stringify({ questions: [w!.shown[0]] })); else if (how === 'bad') say('no'); else if (how === 'decline') say('{"abstain":true}'); else if (how === 'error') call.reply({ status: 500, text: 'the runner stopped' }); else call.fail(new Error('net::ERR_EMPTY_RESPONSE'));
      if (!w) return;
      call.of = null;
      const end = (got: string[], none: Want['none'] = ''): void => { w.state = 'rest'; w.none = none; if (got.length) { w.questions = got; w.shown.push(...got); w.read = reading.get(w)!; } advance(); };
      if (how === 'good') end(questions);
      else if (how === 'decline') { failed.delete(w); end([], 'nothing'); }
      else {
        const fails = how === 'error' || how === 'cut';
        if (fails) failed.add(w); else failed.delete(w);
        w.try = !fails ? w.try + 1 : w.try < 2 ? 2 : 4;
        if (w.try > 3) end([], failed.has(w) ? 'failed' : 'nothing'); else if (now - w.since >= WAIT) end([], 'late'); else expectCall(w, reading.get(w)!);
      }
    },
    async stop() {
      const w = pick(wants); if (!w) return false;
      log.push(`stop ${w.slot.name} (${w.state})`);
      const said = d.asking.stop(requestOf(w));
      if (w.state === 'line' && !/before it was sent/.test(said)) bad(`said “${said}” of one that was never sent`);
      if (w.state === 'out' && !/may still work/.test(said)) bad(`said “${said}” of one that the server has`);
      if (w.state === 'rest') return;
      halt(w); if (!w.questions.length) wants = wants.filter((x) => x !== w); advance();
    },
    async 'stop all'() {
      if (random() < 0.6) return false;
      log.push('stop all');
      d.asking.stopAll();
      for (const w of wants.filter((x) => x.state !== 'rest')) { halt(w); if (!w.questions.length) wants = wants.filter((x) => x !== w); }
    },
    async see() {
      const w = pick(wants.filter((x) => x.questions.length)); if (!w) return false;
      log.push(`see the questions of ${w.slot.name}`);
      d.rows = 0;
      await d.asking.show(requestOf(w));
      await openList(w);
    },
    async pick() {
      if (!list) return false;
      const { shown, want } = list;
      const what = pick(['question', 'question', 'different', 'different', 'go', 'escape']);
      log.push(`in the list of ${want.slot.name}: ${what}`);
      list = null;
      if (what === 'escape') return;
      const alive = wants.includes(want);
      if (what === 'go') { shown.choose('Let these go'); if (alive) { halt(want); wants = wants.filter((x) => x !== want); advance(); } return; }
      if (what === 'different') { if (!shown.titles.includes('Different questions')) return; shown.choose('Different questions'); if (alive && want.state === 'rest') start(want); return; }
      const question = shown.titles[0]!;
      const words = now1(want);
      const before = textOf(want.slot.note);
      const twice = random() < 0.3;
      shown.choose(question); if (twice) shown.choose(shown.titles[1]!);
      await flush();
      const after = textOf(want.slot.note);
      if (!alive || words === null) { if (after !== before) bad('a question was written that has no answer to come from'); return; }
      const cites = `> [!ask] ${question}\n> from [[${want.slot.note.replace(/\.md$/, '')}#^${want.id}]]`;
      if (!after!.includes(cites) || after!.split('> [!ask]').length !== before!.split('> [!ask]').length + 1) bad(`not asked as it should be, once, with its source:\n${after}`);
      halt(want); wants = wants.filter((x) => x !== want); advance();
    },
    async settings() {
      if (random() < 0.7) return false;
      log.push('another server in settings');
      await d.settings(`http://127.0.0.1:9/w${++asked}`);
      for (const w of wants.filter((x) => x.state !== 'rest')) { halt(w); w.none = 'settings'; }
    },
    async restart() {
      if (random() < 0.7) return false;
      log.push('the plugin starts anew');
      d.stop(); d = desk(v); opened = 0; list = null;
      for (const w of wants) halt(w);
      for (const c of calls) c.stopped = false;
      wants = [];
    },
    async wait() { now += Math.floor(random() * 600_000); },
  };
  const names = [...Object.keys(steps), 'ask', 'ask', 'reply', 'reply', 'reply', 'see', 'see', 'see', 'pick', 'pick', 'pick', 'pick', 'pick', 'type', 'write on', 'write on'];
  try {
    for (let i = 0; i < STEPS; i++) {
      now += random() < 0.15 ? 300 : 5000;
      const name = pick(names);
      const text = v.notes();
      if (await steps[name]!() === false) continue;
      await check();
      // The owner's words: what is in the notes is there by a step that writes, and nothing else writes.
      if (['reply', 'stop', 'stop all', 'see', 'settings', 'restart', 'wait'].includes(name) && JSON.stringify(v.notes()) !== JSON.stringify(text)) bad(`“${name}” changed a note`);
    }
  } finally { clock.mockRestore(); soon.mockRestore(); quiet.mockRestore(); wire.mockRestore(); d.stop(); }
  void sending;
  return log;
}

test(`${RUNS} random histories of asking, writing on, stopping and coming back`, async () => {
  const did: Record<string, number> = {};
  for (let i = 0; i < RUNS; i++) for (const line of await history(SEED * 100_000 + i)) { const name = line.replace(/\b(alpha|bravo|carol|delta)\b/g, '…').replace(/Sittings\S+/g, 'a note'); did[name] = (did[name] ?? 0) + 1; }
  if (process.env['KW_RUNS']) console.log(JSON.stringify(did, null, 1));
  // A history in which nothing happens proves nothing.
  for (const must of ['follow up on …', 'finish …', 'in the list of …: question', 'the server answers …: good', 'write on at the end of …: End, words', 'write on at the end of …: a click, a break and words', 'the server answers one that was stopped: good']) expect(did[must] ?? 0).toBeGreaterThan(0);
}, 600_000);
