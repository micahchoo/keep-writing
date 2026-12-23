import { describe, expect, test, spyOn } from 'bun:test';
import { markAnswered, parseAsks } from '../src/asks';
import KeepWritingPlugin from '../src/main';
import { ChoiceModal } from '../src/modals';
import { selectionParagraph } from '../src/selection';
import { fakeVault } from './fake-vault';

const answer = '> [!ask] What happened?\n> from [[Bank/q#^q]]\n\nMy original answer.\n';

describe('marking retains the answer and its owning question', () => {
  for (const [name, changed] of [
    ['answer edited', answer.replace('My original answer.', 'Replacement answer.')],
    ['question edited', answer.replace('What happened?', 'What came next?')],
    ['source replaced', answer.replace('Bank/q#^q', 'Bank/other#^other')],
    ['Ask removed', 'My original answer.\n'],
  ]) {
    test(`refuses ${name} with zero writes`, async () => {
      const v = fakeVault({ 'Sittings/day.md': answer, 'Bank/q.md': '- What happened? ^q' });
      const file = v.file('Sittings/day.md');
      const ask = parseAsks(answer)[0];
      await v.app.vault.process(file, () => changed);
      v.writes.length = 0;
      expect((await markAnswered(v.app, file, ask)).kind).toBe('refused');
      expect(v.writes).toHaveLength(0);
      expect(v.text(file.path)).toBe(changed);
    });
  }

  test('relocates an unchanged Ask and answer, preserving surrounding text', async () => {
    const v = fakeVault({ 'Sittings/day.md': answer, 'Bank/q.md': '- What happened? ^q' });
    const file = v.file('Sittings/day.md');
    const ask = parseAsks(answer)[0];
    await v.app.vault.process(file, () => `Unrelated preface.\n\n${answer}`);
    expect((await markAnswered(v.app, file, ask)).kind).toBe('ok');
    expect(v.text(file.path)).toContain('Unrelated preface.\n\n> [!ask]');
    expect(v.text(file.path)).toMatch(/My original answer\. \^[a-z0-9]{6}/);
  });

  test('list answers retain their first-item anchor and subsequent authored items', async () => {
    const text = answer.replace('My original answer.', '- First answer item.\n- Second answer item.');
    const v = fakeVault({ 'Sittings/day.md': text, 'Bank/q.md': '- What happened? ^q' });
    const result = await markAnswered(v.app, v.file('Sittings/day.md'), parseAsks(text)[0]);
    expect(result.kind).toBe('ok');
    expect(v.text('Sittings/day.md')).toMatch(/- First answer item\. \^[a-z0-9]{6}\n- Second answer item\./);
  });
});

test('an offer finishing after unload opens no chooser', async () => {
  const v = fakeVault({ 'x.md': 'A deliberately selected paragraph.\n', 'Sittings/day.md': '## Asked\n' });
  const source = selectionParagraph(v.app, v.file('x.md'), 'A deliberately selected paragraph.', 0, 'Sittings');
  let release!: (value: { candidates: { question: string }[]; error: null }) => void;
  const plugin = Object.create(KeepWritingPlugin.prototype) as KeepWritingPlugin;
  Object.assign(plugin, { app: v.app, unloaded: false, model: { available: false }, interview: { offerFrom: () => new Promise(resolve => { release = resolve; }) } });
  const show = spyOn(ChoiceModal.prototype, 'open').mockImplementation(() => {});
  try {
    const pending = (plugin as unknown as { offer(...args: unknown[]): Promise<void> }).offer(v.file('Sittings/day.md'), source, 'pointed');
    (plugin as unknown as { unloaded: boolean }).unloaded = true; release({ candidates: [{ question: 'What changed?' }], error: null });
    await pending;
    expect(show).not.toHaveBeenCalled();
    expect(v.writes).toHaveLength(0);
  } finally { show.mockRestore(); }
});

// The model can take half a minute. Someone who asks for a follow-up and then
// finishes has stopped: the reply must not open a chooser over them.
test('finishing while a follow-up composes drops it, and a later one still opens', async () => {
  let release!: (value: unknown) => void;
  const answered = { ref: { path: 'Sittings/day', blockId: 'a' }, ask: {}, questions: ['What changed?'], error: null };
  const plugin = Object.create(KeepWritingPlugin.prototype) as KeepWritingPlugin;
  let finishes = 0;
  let keeps = false;
  Object.assign(plugin, {
    model: { available: true },
    interview: { markAt: (_p: unknown, turn: { kept(): void }) => { if (keeps) turn.kept(); return new Promise(resolve => { release = resolve; }); }, finish: async () => { finishes++; return true; } },
  });
  const command = plugin as unknown as Record<'markUnderCursor' | 'finishUnderCursor', (view: unknown, line: number) => Promise<void>>;
  const document = '> [!ask] What happened?\n> from [[Bank/q#^q]]\n\nMine.\n';
  const view = { file: { path: 'Sittings/day.md' }, editor: { getValue: () => document } };
  const { Notice } = await import('obsidian');
  Object.assign(Notice.prototype, { hide() {} });
  let shown = 0;
  const previous = ChoiceModal.prototype.open;
  ChoiceModal.prototype.open = function () { shown++; };
  try {
    const pending = command.markUnderCursor(view, 3);
    await Promise.resolve();
    // Still keeping: that keeping says so, and Finish adds no second message or write.
    await command.finishUnderCursor(view, 3);
    release(answered);
    await pending;
    expect(finishes).toBe(0);
    expect(shown).toBe(0);
    keeps = true;
    const composing = command.markUnderCursor(view, 3);
    await Promise.resolve();
    await command.finishUnderCursor(view, 3);
    release(answered);
    await composing;
    expect(shown).toBe(0);
    const later = command.markUnderCursor(view, 3);
    await Promise.resolve();
    release(answered);
    await later;
    expect(shown).toBe(1);
  } finally { ChoiceModal.prototype.open = previous; }
});

test('an answer whose list follows with no blank line is kept on its first line', async () => {
  const text = answer.replace('My original answer.', 'Two things:\n- a key\n- a stamp');
  const v = fakeVault({ 'Sittings/day.md': text, 'Bank/q.md': '- What happened? ^q' });
  // Obsidian ends the paragraph where the list starts; the fake runs them together.
  const cache = v.app.metadataCache.getFileCache.bind(v.app.metadataCache);
  const section = (type: string, start: number, end: number) => ({ type, position: { start: { line: start, col: 0, offset: 0 }, end: { line: end, col: 0, offset: 0 } } });
  v.app.metadataCache.getFileCache = (f) => (f.path === 'Sittings/day.md' ? { sections: [section('callout', 0, 1), section('paragraph', 3, 3), section('list', 4, 5)] } : cache(f));
  expect((await markAnswered(v.app, v.file('Sittings/day.md'), parseAsks(text)[0])).kind).toBe('ok');
  expect(v.text('Sittings/day.md')).toMatch(/^Two things: \^[a-z0-9]{6}\n- a key\n- a stamp$/m);
});

test('words underlined into a heading are refused with the reason, not given an id Obsidian cannot read', async () => {
  const text = answer.replace('My original answer.', 'Things I broke\n---\nmore');
  const v = fakeVault({ 'Sittings/day.md': text, 'Bank/q.md': '- What happened? ^q' });
  const section = (type: string, start: number, end: number) => ({ type, position: { start: { line: start, col: 0, offset: 0 }, end: { line: end, col: 0, offset: 0 } } });
  v.app.metadataCache.getFileCache = () => ({ sections: [section('callout', 0, 1), section('heading', 3, 4), section('paragraph', 5, 5)] });
  const marked = await markAnswered(v.app, v.file('Sittings/day.md'), parseAsks(text)[0]);
  expect(marked).toEqual({ kind: 'refused', reason: 'The line of dashes or equals signs turns your words into a heading. Leave a blank line above it, then try again.' });
  expect(v.writes).toHaveLength(0);
});

test('existing native list IDs survive marking and refuse a reassigned Ask without writes', async () => {
  const text = answer.replace('My original answer.', '- First answer item. ^native\n- Second answer item.');
  const v = fakeVault({ 'Sittings/day.md': text, 'Bank/q.md': '- What happened? ^q' });
  const file = v.file('Sittings/day.md');
  const marked = await markAnswered(v.app, file, parseAsks(text)[0]);
  expect(marked).toEqual({ kind: 'ok', ref: { path: 'Sittings/day', blockId: 'native' } });
  expect(v.text(file.path)).toContain('- First answer item. ^native\n- Second answer item.');
  const stale = parseAsks(v.text(file.path))[0];
  await v.app.vault.process(file, data => data.replace('> from [[Bank/q#^q]]', '> from [[Bank/other#^q]]'));
  v.writes.length = 0;
  expect((await markAnswered(v.app, file, stale)).kind).toBe('refused');
  expect(v.writes).toHaveLength(0);
});
