import { expect, test } from 'bun:test';
import KeepWritingPlugin from '../src/main';
import { DEFAULT_SETTINGS } from '../src/settings';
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

// A folder that was a number stopped the plugin from loading (0.12.0 and before).
const WRONG: unknown[] = [7, null, true, [], ['x', 3], {}, { a: 1 }, 'text', -1, 1e999];
test('a value of any wrong type in any setting: the plugin loads, the rest is kept, and the file keeps what stood there', async () => {
  const good = { sittingsFolder: 'Days', bankFolder: 'Asks', model: 'mine', maxTokens: 500, stance: 'A friend.', someone: 'else', lensVersion: LENS_VERSION };
  for (const key of Object.keys(DEFAULT_SETTINGS).filter((k) => k !== 'apiKey' && k !== 'lensVersion')) {
    for (const value of WRONG) {
      const h = host({ ...good, [key]: value });
      await h.plugin.loadSettings();
      const { settings } = h.plugin;
      const now = settings[key as keyof typeof settings];
      expect([key, typeof now, Array.isArray(now)]).toEqual([key, typeof DEFAULT_SETTINGS[key as keyof typeof settings], Array.isArray(DEFAULT_SETTINGS[key as keyof typeof settings])]);
      for (const [k, v] of Object.entries(good)) if (k !== key) expect((settings as unknown as Record<string, unknown>)[k]).toEqual(v);
      if (key !== 'updateOfferedFor' && key !== 'starterOffered') {
        await h.plugin.saveSettings();
        const saved = h.writes.at(-1) as Record<string, unknown>;
        // What could be used is saved as it is used; what could not stands as it stood.
        if (typeof value !== typeof DEFAULT_SETTINGS[key as keyof typeof settings]) expect([key, saved[key]]).toEqual([key, value]);
      }
    }
  }
});

test('a wrong value goes when its owner changes that setting', async () => {
  const h = host({ sittingsFolder: 7, bankShare: 'much' });
  await h.plugin.loadSettings();
  h.plugin.settings.sittingsFolder = 'Days';
  await h.plugin.saveSettings();
  expect(h.writes.at(-1)).toMatchObject({ sittingsFolder: 'Days', bankShare: 'much' });
  // And it does not come back when they choose the default again.
  h.plugin.settings.sittingsFolder = DEFAULT_SETTINGS.sittingsFolder;
  await h.plugin.saveSettings();
  expect(h.writes.at(-1)).toMatchObject({ sittingsFolder: DEFAULT_SETTINGS.sittingsFolder });
});

test('a settings file that cannot be read is kept beside the new one before anything is saved', async () => {
  for (const broken of [undefined, [], 'text', 7]) {
    const h = host(broken);
    const files: Record<string, string> = { '.obsidian/plugins/keep-writing/data.json': '{"sittingsFolder": "Da' };
    Object.assign(h.plugin.app, { vault: { configDir: '.obsidian', adapter: { exists: async (p: string) => p in files, read: async (p: string) => files[p], write: async (p: string, t: string) => { files[p] = t; } } } });
    Object.assign(h.plugin, { manifest: { id: 'keep-writing', dir: '.obsidian/plugins/keep-writing' } });
    await h.plugin.loadSettings();
    expect(h.writes).toEqual([]);
    await h.plugin.saveSettings();
    expect(files['.obsidian/plugins/keep-writing/data-unreadable.json']).toBe('{"sittingsFolder": "Da');
    expect(h.writes).toHaveLength(1);
  }
  const none = host(null);
  await none.plugin.loadSettings();
  await none.plugin.saveSettings();
  expect(none.writes).toHaveLength(1);
});

test('each broken settings file is kept, the second beside the first, and the same one only once', async () => {
  const dir = '.obsidian/plugins/keep-writing';
  const files: Record<string, string> = {};
  const start = async (text: string): Promise<void> => {
    files[`${dir}/data.json`] = text;
    const h = host('broken');
    Object.assign(h.plugin.app, { vault: { configDir: '.obsidian', adapter: { exists: async (p: string) => p in files, read: async (p: string) => files[p], write: async (p: string, t: string) => { files[p] = t; } } } });
    Object.assign(h.plugin, { manifest: { id: 'keep-writing', dir } });
    await h.plugin.loadSettings();
    await h.plugin.saveSettings();
  };
  for (const text of ['{first', '{second', '{first', '{third']) await start(text);
  delete files[`${dir}/data.json`];
  expect(files).toEqual({ [`${dir}/data-unreadable.json`]: '{first', [`${dir}/data-unreadable-2.json`]: '{second', [`${dir}/data-unreadable-3.json`]: '{third' });
});

test('a question refused on another device meanwhile stays refused when this one saves; one put back here is not', async () => {
  let onDisk: unknown = { refusedQuestions: ['kw-a', 'kw-b'] };
  const h = host(null);
  Object.assign(h.plugin, { loadData: async () => onDisk, saveData: async (value: unknown) => { onDisk = value; } });
  await h.plugin.loadSettings();
  onDisk = { refusedQuestions: ['kw-a', 'kw-b', 'kw-other'] };
  await h.plugin.saveSettings();
  expect(onDisk).toMatchObject({ refusedQuestions: ['kw-a', 'kw-b', 'kw-other'] });
  const refuse = (h.plugin as unknown as { refuseQuestion(id: string, is: boolean): Promise<void> }).refuseQuestion.bind(h.plugin);
  onDisk = { ...(onDisk as object), refusedQuestions: ['kw-a', 'kw-b', 'kw-other', 'kw-third'] };
  await refuse('kw-a', false);
  await refuse('kw-new', true);
  expect(onDisk).toMatchObject({ refusedQuestions: ['kw-b', 'kw-other', 'kw-third', 'kw-new'] });
});
