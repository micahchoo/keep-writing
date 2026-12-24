// Asking for questions and writing on, one behaviour at a time. All of it in any order is asking-random.test.ts.
import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import * as obsidian from 'obsidian';
import { SETTINGS_CHANGED, UNTIL } from '../src/asking';
import { statusLine } from '../src/asking-view';
import { composeFollowUps } from '../src/bonsai';
import type { Paragraph } from '../src/paragraphs';
import { desk } from './desk';
import { fakeVault } from './fake-vault';

const DAY = 'Sittings/2026-01-05.md';
const day = () => fakeVault({
  [DAY]: '## Asked\n\n> [!ask] which chair?\n> from [[Bank/lab#^b1]]\n\nThe green one.\n\n> [!ask] who phoned?\n> from [[Bank/lab#^b2]]\n\nMy sister.\n',
  'Pieces/river.md': 'The river rose twice that year.\n\nNobody wrote it down.\n',
  'Bank/lab.md': '---\nkind: bank\n---\n\n- which chair? ^b1\n- who phoned? ^b2\n',
});
interface Call { user: string; answer(content: unknown): Promise<void>; fail(status: number): Promise<void> }
let calls: Call[] = [];
let wire: ReturnType<typeof spyOn>;
let quiet: ReturnType<typeof spyOn>;
const flush = async (): Promise<void> => { for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 0)); };
beforeEach(() => {
  calls = [];
  quiet = spyOn(console, 'debug').mockImplementation(() => {});
  wire = spyOn(obsidian, 'requestUrl').mockImplementation(((req: { body: string }) => new Promise((reply) => {
    calls.push({
      user: (JSON.parse(req.body) as { messages: { content: string }[] }).messages[1]!.content,
      answer: async (content) => { (reply as (r: unknown) => void)({ status: 200, text: JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }] }) }); await flush(); },
      fail: async (status) => { (reply as (r: unknown) => void)({ status, text: 'model not found' }); await flush(); },
    });
  })) as unknown as typeof obsidian.requestUrl);
});
afterEach(() => { wire.mockRestore(); quiet.mockRestore(); });

const at = (v: ReturnType<typeof day>, words: string): [string, number] => [v.text(DAY), v.text(DAY).split('\n').findIndex((l) => l.startsWith(words))];
const mark = async (d: ReturnType<typeof desk>, v: ReturnType<typeof day>, words: string): Promise<void> => { await d.press('mark', v.file(DAY), ...at(v, words)); await flush(); };
const ASKED = { questions: ['Which leg was short?', 'Who bought it?'] };
const selection = (d: ReturnType<typeof desk>, v: ReturnType<typeof day>): Paragraph =>
  d.plugin.interview.selection({ file: v.file('Pieces/river.md'), selected: 'The river rose twice that year.', line: 0, document: v.text('Pieces/river.md') })!;

test('follow-ups that come open nothing and write nothing; called for, one is asked with its source', async () => {
  const v = day(); const d = desk(v);
  await mark(d, v, 'The green');
  const before = v.text(DAY);
  await calls[0]!.answer(ASKED);
  expect([d.lists.length, d.arrived.length, v.text(DAY)]).toEqual([0, 1, before]);
  expect(d.asking.news(d.arrived[0]!)).toBe('2 follow-ups are ready.');
  await d.asking.open();
  expect(d.lists[0]?.titles).toEqual(['Which leg was short?', 'Who bought it?', 'Different questions', 'Let these go']);
  expect([d.lists[0]?.head, d.lists[0]?.foot]).toEqual([['“The green one.” · 2026-01-05'], UNTIL]);
  d.lists[0]!.choose('Who bought it?');
  await flush();
  const id = / \^(\w+)$/m.exec(before)![1];
  expect(v.text(DAY)).toContain(`> [!ask] Who bought it?\n> from [[Sittings/2026-01-05#^${id}]]`);
  expect(d.asking.requests.list()).toHaveLength(0);
  d.stop();
});

test('“Different questions” leaves out all that was shown, and the old ones stay until others come', async () => {
  const v = day(); const d = desk(v);
  await mark(d, v, 'The green');
  await calls[0]!.answer(ASKED);
  await d.asking.open();
  d.lists[0]!.choose('Different questions');
  await flush();
  const [request] = d.asking.requests.list();
  expect(request?.questions.map((q) => q.question)).toEqual(ASKED.questions);
  // One of these was shown before.
  await calls[1]!.answer({ questions: ['Who bought it?', 'Where does it stand now?'] });
  expect(request?.questions.map((q) => q.question)).toEqual(['Where does it stand now?']);
  d.asking.retry(request!);
  await flush();
  await calls[2]!.answer({ abstain: true });
  expect(request?.questions.map((q) => q.question)).toEqual(['Where does it stand now?']);
  expect(d.asking.news(request!)).toBe('No different questions this time. The ones from before still wait.');
  d.stop();
});

test('a press just after a press is the same press; later it says that they are being made', async () => {
  const v = day(); const d = desk(v);
  await mark(d, v, 'The green');
  const said = d.said.length;
  await mark(d, v, 'The green');
  expect(d.said.slice(said)).toEqual([]);
  const clock = spyOn(Date, 'now').mockReturnValue(Date.now() + 1500);
  try { await mark(d, v, 'The green'); } finally { clock.mockRestore(); }
  expect([d.said.at(-1), calls.length]).toEqual(['Follow-ups for this answer are being made already.', 1]);
  d.stop();
});

test('the answer changes and no other questions come: the old ones are still said to be about the words before', async () => {
  const v = day(); const d = desk(v);
  await mark(d, v, 'The green');
  await calls[0]!.answer(ASKED);
  await v.app.vault.process(v.file(DAY), (t) => t.replace('The green one.', 'The blue one.'));
  const [request] = d.asking.requests.list();
  d.asking.retry(request!);
  expect(d.asking.begun(request!)).toStartWith('Questions are being made.');
  await flush();
  await calls[1]!.answer({ abstain: true });
  expect(await d.asking.standing(request!)).toBe('changed');
  expect(d.asking.about(request!)).toContain('The green one.');
  d.stop();
});

test('a second answer stands in line, and stopped there it is never sent', async () => {
  const v = day(); const d = desk(v);
  await mark(d, v, 'The green');
  await mark(d, v, 'My sister');
  expect(calls).toHaveLength(1);
  const [first, second] = d.asking.requests.list();
  expect(d.asking.state(second!, 'same')).toBe('Follow-ups are in line, and are sent when the ones before them have come.');
  expect(d.asking.stop(second!)).toBe('Stopped before it was sent.');
  expect(d.asking.stop(first!)).toContain('Your server may still work on it for a while.');
  expect(d.asking.requests.stillOut).toBe(1);
  await calls[0]!.answer('not what was asked for');
  expect([calls.length, d.asking.requests.stillOut, d.arrived.length]).toEqual([1, 0, 0]);
  d.stop();
});

test('the server in settings changes: no retry goes to the old one, and the request says why it ended', async () => {
  const v = day(); const d = desk(v);
  await mark(d, v, 'The green');
  await d.settings('http://127.0.0.1:9/other');
  await calls[0]!.answer('no questions here');
  expect(calls).toHaveLength(1);
  expect(d.asking.state(d.asking.requests.list()[0]!, 'same')).toBe(SETTINGS_CHANGED);
  d.stop();
});

test('questions about a selection wait too, and are not asked when the paragraph was changed since', async () => {
  const v = day(); const d = desk(v);
  d.asking.paragraph(v.file(DAY), selection(d, v), 'pointed');
  await flush();
  await calls[0]!.answer(ASKED);
  expect(d.lists).toHaveLength(0);
  await d.asking.open();
  await v.app.vault.process(v.file('Pieces/river.md'), (t) => t.replace('twice', 'three times'));
  const before = v.text(DAY);
  d.lists[0]!.choose('Who bought it?');
  await flush();
  expect(v.text(DAY)).toBe(before);
  const [request] = d.asking.requests.list();
  expect(d.asking.state(request!, await d.asking.standing(request!))).toBe('2 questions wait. The paragraph in river is gone or was changed. They cannot be asked while it is so.');
  await v.app.vault.process(v.file('Pieces/river.md'), (t) => t.replace('three times', 'twice'));
  await d.asking.open();
  d.lists[1]!.choose('Who bought it?');
  await flush();
  expect(v.text(DAY)).toContain('> [!ask] Who bought it?\n> from [[Pieces/river#^kw-');
  d.stop();
});

test('the daily note that a question was drawn for is gone: it is not asked anywhere else', async () => {
  const v = day(); const d = desk(v);
  d.asking.paragraph(v.file(DAY), selection(d, v), 'picked');
  await flush();
  await calls[0]!.answer(ASKED);
  await d.asking.open();
  await v.app.fileManager.trashFile(v.file(DAY));
  d.lists[0]!.choose('Who bought it?');
  await flush();
  expect(d.said.at(-1)).toBe('2026-01-05 is gone, so the question was not asked. Draw again in another daily note.');
  expect(v.notes()[DAY]).toBeUndefined();
  d.stop();
});

test('a paragraph is never a dead end: a failure is said, and one fixed question waits', async () => {
  const v = day(); const d = desk(v);
  d.asking.paragraph(v.file(DAY), selection(d, v), 'pointed');
  await flush();
  await calls[0]!.fail(404);
  expect(d.asking.news(d.arrived[0]!)).toBe('The model did not answer. HTTP 404: model not found. One fixed question waits instead.');
  d.stop();
  // With the model off nothing is waited for, so the list opens with the press.
  const off = desk(v, { enableModel: false });
  off.asking.paragraph(v.file(DAY), selection(off, v), 'pointed');
  expect(off.lists[0]?.titles).toEqual(['what would you write under this now?']);
  off.stop();
});

test('after the plugin is unloaded a reply shows and writes nothing', async () => {
  const v = day(); const d = desk(v);
  d.asking.paragraph(v.file(DAY), selection(d, v), 'pointed');
  await flush();
  const before = v.writes.length;
  d.stop();
  await calls[0]!.answer(ASKED);
  expect([d.lists.length, d.arrived.length, v.writes.length, calls.length]).toEqual([0, 0, before, 1]);
});

test('a question is waited for far longer than half a minute, and a server that is late is not sent a second one', async () => {
  const waits: number[] = [];
  const timer = window.setTimeout.bind(window);
  const spy = spyOn(window, 'setTimeout').mockImplementation(((f: () => void, ms: number) => { waits.push(ms); return timer(f, ms); }) as typeof window.setTimeout);
  const v = day(); const d = desk(v);
  try { await mark(d, v, 'The green'); } finally { spy.mockRestore(); }
  expect(Math.max(...waits)).toBe(20 * 60_000);
  d.stop();
  let sent = 0;
  const log: string[] = [];
  const cfg = { baseUrl: 'http://x/v1', model: 'm', timeoutMs: 20, fetcher: () => { sent++; return new Promise<never>(() => {}); }, onLog: (e: { reason?: string }) => { log.push(e.reason ?? ''); } };
  expect(await composeFollowUps(cfg, 'which chair?', 'The green one.', [], [], 'me', { stance: 's', lens: 'l' })).toEqual([]);
  expect([sent, log]).toEqual([1, ['timeout after 20 ms']]);
});

test('the status bar says what waits, and nothing when there is nothing', () => {
  const job = { stop: new AbortController(), sent: null };
  const q = [{ question: 'a?' }];
  expect([[], [{ job, questions: [] }], [{ job: null, questions: q }], [{ job: null, questions: q }, { job, questions: q }], [{ job: null, questions: [] }]].map(statusLine))
    .toEqual(['', 'Making questions', 'Questions wait', 'Questions wait (2), more being made', 'No questions came']);
});

test('a reply that cannot be used is asked for again, four times at most, and all within the 20 minutes', async () => {
  const v = day(); const d = desk(v);
  let now = Date.now(); const clock = spyOn(Date, 'now').mockImplementation(() => now);
  await mark(d, v, 'The green');
  for (let i = 0; i < 4; i++) { expect(calls).toHaveLength(i + 1); now += 4 * 60_000; await calls[i]!.answer('nothing of use'); }
  expect(calls).toHaveLength(4);
  expect(d.asking.requests.list()[0]).toMatchObject({ job: null, trouble: 'The model had no usable question about this answer.' });

  await mark(d, v, 'My sister');
  now += 12 * 60_000; await calls[4]!.answer('nothing of use');
  expect(calls).toHaveLength(6);
  now += 9 * 60_000; await calls[5]!.answer('nothing of use');
  expect(calls).toHaveLength(6);
  expect(d.asking.requests.list()[1]).toMatchObject({ job: null, trouble: 'There was no usable answer in 20 minutes. Check the server in keep-writing’s settings, or turn AI questions off.' });
  clock.mockRestore(); d.stop();
});

test('an answer whose id was made plain text is still known, and gets an id when a question is picked', async () => {
  const v = day(); const d = desk(v);
  await mark(d, v, 'The green');
  const id = / \^(\w+)$/m.exec(v.text(DAY))![1]!;
  await calls[0]!.answer(ASKED);
  await v.app.vault.process(v.file(DAY), (text: string) => text.replace(`^${id}`, `^${id} and more`));
  await d.asking.open();
  expect(d.lists[0]?.titles).toContain('Who bought it?');
  const before = v.text(DAY);
  d.lists[0]!.choose('Who bought it?');
  await flush();
  const now = /The green one\. \^\w+ and more \^(\w+)$/m.exec(v.text(DAY));
  expect(now?.[1]).not.toBe(id);
  expect(v.text(DAY)).toContain(`> [!ask] Who bought it?\n> from [[Sittings/2026-01-05#^${now![1]}]]`);
  expect(before).toContain(`^${id} and more\n`);
  d.stop();
});

test('a pick from a list whose questions are gone asks nothing, and says so', async () => {
  const v = day(); const d = desk(v);
  await mark(d, v, 'The green');
  await calls[0]!.answer(ASKED);
  await d.asking.open();
  d.lists[0]!.choose('Let these go');
  const before = v.text(DAY);
  d.lists[0]!.choose('Who bought it?');
  await flush();
  expect([v.text(DAY), d.said.at(-1)]).toEqual([before, 'This list was of questions that are gone. Nothing was asked.']);
  d.stop();
});

test('the answer is deleted while its list is open: the pick writes nothing, and the questions wait', async () => {
  const v = day(); const d = desk(v);
  await mark(d, v, 'The green');
  await calls[0]!.answer(ASKED);
  await d.asking.open();
  await v.app.vault.process(v.file(DAY), (text: string) => text.replace(/The green one.*\n/, ''));
  const before = v.text(DAY);
  d.lists[0]!.choose('Who bought it?');
  await flush();
  expect(v.text(DAY)).toBe(before);
  expect(d.said.at(-1)).toStartWith('The question was not asked. The answer is not in 2026-01-05 now');
  expect(d.asking.requests.list()).toHaveLength(1);
  d.stop();
});

test('a stopped request brings its reply late: the questions from before are still about the words before', async () => {
  const v = day(); const d = desk(v);
  await mark(d, v, 'The green');
  await calls[0]!.answer(ASKED);
  const [request] = d.asking.requests.list();
  await v.app.vault.process(v.file(DAY), (text: string) => text.replace('The green one.', 'The green one, by the stove.'));
  d.asking.retry(request!);
  await flush();
  d.asking.stop(request!);
  await calls[1]!.answer({ questions: ['Where does it stand now?'] });
  expect(await d.asking.standing(request!)).toBe('changed');
  d.stop();
});
