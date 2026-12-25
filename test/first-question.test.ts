// The question in a new daily note, when the note is still being made: by Obsidian, or by another program that fills it.

import { expect, test } from 'bun:test';
import { Interview } from '../src/interview';
import type { InterviewHost, Writing } from '../src/interview';
import { DEFAULT_SETTINGS } from '../src/settings';
import { fakeVault } from './fake-vault';

const DAY = 'Sittings/2026-12-10.md';
const ASKED = '> [!ask] which chair is nearest?\n> from [[Bank/lab#^b1]]';

function newNote(text = '') {
  const v = fakeVault({ 'Bank/lab.md': '---\nkind: bank\n---\n- which chair is nearest? ^b1\n', [DAY]: text });
  const i = new Interview({ app: v.app, settings: { ...DEFAULT_SETTINGS }, model: {} } as unknown as InterviewHost, { placeCursor: () => true, notice: () => {}, settle: () => Promise.resolve(), leave: () => Promise.resolve() });
  return { v, seed: (written: Writing) => i.seed(v.file(DAY), written) };
}

/** A hand that does nothing, and a program that writes `text` at the first look afterwards. */
const filledLater = (v: ReturnType<typeof newNote>['v'], text: string, looks = 3): Writing => ({
  is: false,
  opened: () => Promise.resolve(),
  passes: async () => {
    if (looks === 3) await v.app.vault.process(v.file(DAY), () => text);
    return looks-- > 0;
  },
});

test('nothing is read or written before the note is in its pane', async () => {
  const { v, seed } = newNote();
  let reads = 0;
  const { vault } = v.app;
  for (const name of ['read', 'cachedRead'] as const) {
    const real = vault[name].bind(vault);
    vault[name] = (file) => { reads++; return real(file); };
  }
  let open = (): void => {};
  const opened = new Promise<void>((resolve) => { open = resolve; });
  const done = seed({ is: false, opened: () => opened, passes: () => Promise.resolve(false) });
  await new Promise((resolve) => { setTimeout(resolve, 5); });
  expect(reads).toBe(0);
  open();
  expect(await done).toBe(true);
  expect(v.text(DAY)).toContain(ASKED);
});

test('a program that fills the note anew a moment later takes the question away: it is put in once more', async () => {
  const { v, seed } = newNote();
  await seed(filledLater(v, 'Weather: fog\n\n## Asked\n'));
  expect(v.text(DAY)).toBe(`Weather: fog\n\n## Asked\n\n${ASKED}\n\n`);
});

test('undo of the question is not such a program: it stays away', async () => {
  const { v, seed } = newNote('## Asked\n');
  await seed(filledLater(v, '## Asked\n'));
  expect(v.text(DAY)).toBe('## Asked\n');
});

test('whoever has begun to write gets no second one', async () => {
  const { v, seed } = newNote();
  const written = filledLater(v, 'Fog.\n');
  await seed({ ...written, passes: async () => { const more = await written.passes(); Object.assign(hand, { is: true }); return more; }, get is() { return hand.is; } });
  expect(v.text(DAY)).toBe('Fog.\n');
});
const hand = { is: false };

test('a program that takes it away each time is not fought with', async () => {
  const { v, seed } = newNote();
  let n = 0;
  await seed({ is: false, opened: () => Promise.resolve(), passes: async () => { await v.app.vault.process(v.file(DAY), () => `Fog ${n}.\n`); return n++ < 4; } });
  expect(v.writes.filter((w) => w.text.includes(ASKED)).length).toBe(2);
});
