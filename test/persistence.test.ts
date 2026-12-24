import { expect, test } from 'bun:test';
import KeepWritingPlugin from '../src/main';
import { LENS_VERSION, MAX_LENS_WORDS, REVISIT_WHERE } from '../src/lens';
function host(data: unknown, initial?: string, fail = false) {
  let secret = initial;
  const writes: unknown[] = [];
  const plugin = Object.create(KeepWritingPlugin.prototype) as KeepWritingPlugin;
  Object.assign(plugin, {
    app: { secretStorage: { getSecret: () => secret, setSecret: (_name: string, value: string) => { if (!fail) secret = value; } } },
    loadData: async () => data,
    saveData: async (value: unknown) => { writes.push(value); },
  });
  return { plugin, writes, secret: () => secret };
}
test('legacy token migrates before plaintext is removed, and a saved offer from 0.2.9 is dropped', async () => {
  const offer = { sitting: 'Sittings/day.md', ref: { path: 'Sittings/day', blockId: 'a' }, questions: ['What changed?'] };
  const h = host({ apiKey: 'synthetic-test-key', followUpOffer: offer });
  await h.plugin.loadSettings();
  expect(h.secret()).toBe('synthetic-test-key');
  expect(h.plugin.settings.apiKey).toBe('synthetic-test-key');
  expect(h.writes[0]).not.toHaveProperty('apiKey');
  expect(h.writes[0]).not.toHaveProperty('followUpOffer');
  await h.plugin.saveSettings();
  expect(h.writes.at(-1)).not.toHaveProperty('apiKey');
});
test('failed secret migration preserves existing data; an existing secret takes precedence', async () => {
  const failed = host({ apiKey: 'synthetic-test-key' }, undefined, true);
  await expect(failed.plugin.loadSettings()).rejects.toThrow('migration failed');
  expect(failed.writes).toEqual([]);
  const stored = host({ apiKey: 'old-test-key' }, 'new-test-key');
  await stored.plugin.loadSettings();
  expect(stored.plugin.settings.apiKey).toBe('new-test-key');
  expect(stored.writes[0]).not.toHaveProperty('apiKey');
});
test('a stored folder list is read clean: a folder named twice is one folder', async () => {
  const h = host({ writingFolders: ['Pieces', 'Pieces/', ' '] });
  await h.plugin.loadSettings();
  expect(h.plugin.settings.writingFolders).toEqual(['Pieces']);
});

// `validate` guards the box; data.json can hold anything. A Lens the box
// would have refused is not used.
test('a stored Lens is read clean: over the limit or not text, the shipped one is used', async () => {
  const long = Array.from({ length: MAX_LENS_WORDS + 1 }, () => 'w').join(' ');
  const h = host({ craftLens: long, invitationLens: '  Ask about now.  ', lensVersion: LENS_VERSION });
  await h.plugin.loadSettings();
  expect(h.plugin.settings.craftLens).toBe('');
  expect(h.plugin.settings.invitationLens).toBe('Ask about now.');
});

// Before 2026-09-29 a Lens followed the where-to-look list; it holds the list
// now. An owner's old Lens keeps the list it was written after, and that is
// saved once, so the next load reads it as it is.
test('a Lens saved before the list moved into it is loaded with the list in front, and saved', async () => {
  const h = host({ craftLens: 'Ask about the tools.' });
  await h.plugin.loadSettings();
  expect(h.plugin.settings.craftLens).toBe(`${REVISIT_WHERE}\n\nAsk about the tools.`);
  expect(h.writes.at(-1)).toMatchObject({ craftLens: `${REVISIT_WHERE}\n\nAsk about the tools.`, lensVersion: LENS_VERSION });
});

test('bank weights survive saving and loading, including a paused custom bank', async () => {
  const h = host({ bankWeights: { 'ordinary-life.md': 60, 'garden.md': 0, 'broken.md': '25' } });
  await h.plugin.loadSettings();
  expect(h.plugin.settings.bankWeights).toEqual({ 'ordinary-life.md': 60, 'garden.md': 0 });
  await h.plugin.saveSettings();
  const reopened = host(h.writes.at(-1));
  await reopened.plugin.loadSettings();
  expect(reopened.plugin.settings.bankWeights).toEqual(h.plugin.settings.bankWeights);
});

test('older settings acquire the default mix without a settings write', async () => {
  const h = host({ bankShare: 0.25 });
  await h.plugin.loadSettings();
  expect(h.plugin.settings.bankWeights).toEqual({});
  expect(h.plugin.settings.bankShare).toBe(0.25);
  expect(h.writes).toEqual([]);
});

// A release that brings new questions says so once, on the first load of that
// version, and never again for it: the command stays for anyone who said no.
test('new questions are offered once per version, and only when installed banks lack some', async () => {
  const { OfferModal } = await import('../src/modals');
  const { STARTER_BANK } = await import('../src/starter-bank');
  const { fakeVault } = await import('./fake-vault');
  const shown: unknown[] = [];
  const previous = OfferModal.prototype.open;
  OfferModal.prototype.open = function () { shown.push(this); };
  try {
    const learning = STARTER_BANK.find((b) => b.name === 'learning.md')!;
    const lines = learning.markdown.trimEnd().split('\n');
    const v = fakeVault({ 'Bank/learning.md': `${lines.slice(0, -1).join('\n')}\n` });
    const h = host({});
    await h.plugin.loadSettings();
    Object.assign(h.plugin, { app: { ...v.app, secretStorage: h.plugin.app.secretStorage }, manifest: { version: '0.5.0' } });
    const offer = () => (h.plugin as unknown as { offerNewQuestions(): Promise<void> }).offerNewQuestions();

    await offer();
    expect(shown).toHaveLength(1);
    expect(h.plugin.settings.updateOfferedFor).toBe('0.5.0');
    await offer();
    expect(shown).toHaveLength(1);
  } finally { OfferModal.prototype.open = previous; }
});
