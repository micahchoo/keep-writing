// An old text to read again: which one comes, what is on the page, and what is written when somebody writes about it.

import { describe, expect, test } from 'bun:test';
import { withoutIds } from '../src/blocks';
import { composeRevisit } from '../src/bonsai';
import { Interview, STRANGER_QUESTION } from '../src/interview';
import { oldText, pageOf } from '../src/read-again';
import type { OldText } from '../src/read-again';
import { DEFAULT_SETTINGS } from '../src/settings';
import { fakeVault, mulberry32 } from './fake-vault';

const NOW = new Date('2026-03-31T12:00:00');
const TWELVE = 'We walked to the well before the heat came, and my grandmother counted the steps aloud';
const LONG = `${TWELVE} so that I would not run ahead of her on the wet stones.`;
const SHELVES = { writingFolders: ['Sittings', 'Pieces'], sittingsFolder: 'Sittings', bankFolder: 'Bank' };

/** Every text there is, by asking until one comes again. */
async function all(notes: Record<string, string>, set: (v: ReturnType<typeof fakeVault>) => void = () => {}, seed = 1): Promise<OldText[]> {
  const v = fakeVault(notes);
  set(v);
  const seen = new Set<string>();
  const out: OldText[] = [];
  const random = mulberry32(seed);
  for (;;) {
    const text = await oldText(v.app, SHELVES, new Set(seen), null, random, NOW);
    if (!text || seen.has(text.paragraph.key)) return out;
    seen.add(text.paragraph.key);
    out.push(text);
  }
}
const from = async (...a: Parameters<typeof all>): Promise<string[]> => (await all(...a)).map((t) => t.paragraph.file.path);

describe('which text comes', () => {
  test('one of three weeks or older, by the day that the note says', async () => {
    expect((await from({
      'Sittings/2026-03-30.md': LONG, 'Sittings/2026-03-11.md': LONG, 'Sittings/2026-03-10.md': LONG,
      'Pieces/Old.md': `---\ndate: 2019\n---\n${LONG}\n`, 'Pieces/New.md': `---\ndate: 2026-03-20\n---\n${LONG}\n`,
      'Bank/own.md': LONG, 'Elsewhere/x.md': LONG,
    })).sort()).toEqual(['Pieces/Old.md', 'Sittings/2026-03-10.md']);
  });

  test('not a page, a template, a copy of a sync, or a note that is open', async () => {
    expect(await from({
      'Pieces/About.md': `---\nstatus: page\n---\n${LONG}\n`, 'Pieces/Templates/Day.md': LONG, 'Sittings/2025-01-01.sync-conflict-20260101-101010-ABC.md': LONG, 'Pieces/Good.md': LONG,
    })).toEqual(['Pieces/Good.md']);
  });

  test('not what somebody else wrote, and not a folder that Obsidian leaves out', async () => {
    expect((await from({
      'Pieces/Clip.md': `---\nsource: "https://example.org/a"\n---\n${LONG}\n`, 'Pieces/List.md': `---\nsource:\n  - https://example.org/a\n---\n${LONG}\n`, 'Pieces/Tag.md': `---\ntags:\n  - clippings\n---\n${LONG}\n`,
      'Pieces/Mine.md': `---\nsource: my own diary\ntags:\n  - garden\n---\n${LONG}\n`, 'Pieces/Attic/x.md': LONG,
    }, (v) => { Object.assign(v.app.metadataCache, { isUserIgnored: (path: string) => path.startsWith('Pieces/Attic/') }); })).sort()).toEqual(['Pieces/Mine.md']);
  });

  test('a note opened lately, a remark, and a note without a known day come only when there is nothing else', async () => {
    const notes = { 'Pieces/Lately.md': LONG, 'Pieces/Short.md': `${TWELVE}.`, 'Pieces/Unknown.md': LONG, 'Pieces/Good.md': LONG };
    const paths = await from(notes, (v) => {
      v.app.workspace.getLastOpenFiles = () => ['Pieces/Lately.md'];
      v.file('Pieces/Unknown.md').stat.mtime = NOW.getTime() - 2 * 86_400_000;
    });
    expect(paths).toEqual(['Pieces/Good.md', 'Pieces/Lately.md', 'Pieces/Short.md', 'Pieces/Unknown.md']);
  });

  test('a note of today without a day in it is not old', async () => {
    expect(await from({ 'Pieces/Now.md': LONG }, (v) => { v.file('Pieces/Now.md').stat.mtime = NOW.getTime() - 3_600_000; })).toEqual([]);
  });

  test('each note has the same chance, also beside one of a thousand paragraphs', async () => {
    const v = fakeVault({ 'Pieces/Long.md': Array.from({ length: 1000 }, (_, i) => `${LONG} ${i}`).join('\n\n'), 'Pieces/A.md': LONG, 'Pieces/B.md': LONG });
    const random = mulberry32(7);
    let long = 0;
    for (let i = 0; i < 150; i++) if ((await oldText(v.app, SHELVES, new Set(), null, random, NOW))?.paragraph.file.path === 'Pieces/Long.md') long++;
    expect(long).toBeGreaterThan(30);
    expect(long).toBeLessThan(70);
  });

  test('when all were seen they come again, but not the one that is on the page', async () => {
    const v = fakeVault({ 'Pieces/A.md': LONG, 'Pieces/B.md': LONG });
    const seen = new Set<string>();
    const random = mulberry32(3);
    let last: string | null = null;
    for (let i = 0; i < 12; i++) {
      const text = await oldText(v.app, SHELVES, seen, last, random, NOW);
      expect(text?.paragraph.key).not.toBe(last ?? '');
      last = text?.paragraph.key ?? null;
      seen.add(last ?? '');
    }
    const one = fakeVault({ 'Pieces/A.md': LONG });
    const only = await oldText(one.app, SHELVES, new Set(), null, random, NOW);
    expect(await oldText(one.app, SHELVES, new Set([only?.paragraph.key ?? '']), only?.paragraph.key, random, NOW)).toBeNull();
  });

  test('one that was asked about and answered is over', async () => {
    const [text] = await all({ 'Pieces/A.md': LONG });
    expect(await from({ 'Pieces/A.md': LONG, 'Sittings/2026-03-30.md': `---\nanswers:\n  - "[[Pieces/A#^${text?.paragraph.ref.blockId}]]"\n---\nYes.\n` })).toEqual([]);
  });
});

describe('words that no space stands between', () => {
  test.each([
    ['Chinese', '天热之前我们走到井边，祖母大声数着台阶，好让我不要在潮湿的石头上跑到她前面去。那天没有人唱歌。'],
    ['Japanese', '暑くなる前に私たちは井戸まで歩いた。祖母は声に出して段を数え、濡れた石の上で私が先に走らないようにした。'],
    ['Thai', 'เราเดินไปที่บ่อน้ำก่อนที่อากาศจะร้อนและคุณยายนับขั้นบันไดเสียงดังเพื่อไม่ให้ฉันวิ่งนำหน้าท่านไปบนก้อนหินที่เปียก'],
  ])('%s: a text comes, and a long one is cut into pages', async (_, words) => {
    expect((await all({ 'Pieces/A.md': `---\ndate: 2019-01-01\n---\n${words}\n` }))[0]?.page).toEqual([words]);
    expect(await all({ 'Pieces/A.md': `---\ndate: 2019-01-01\n---\n${words.slice(0, 6)}\n` })).toEqual([]);
    expect((await all({ 'Pieces/A.md': Array.from({ length: 40 }, (__, i) => `${words}${i}`).join('\n\n') })).length).toBeGreaterThan(3);
  });
});

describe('how much of a note is one text', () => {
  test('an answer with its paragraphs, and not the question above it or the next one', async () => {
    const texts = await all({ 'Sittings/2025-01-01.md': `## Asked\n\n> [!ask] What did you count?\n> from [[Bank/own#^b1]]\n\n${LONG} ^abc123\n\nThen we sat down.\n\n- one\n- two\n\n> [!ask] And?\n> from [[Bank/own#^b2]]\n\nNo.\n` });
    expect(texts).toHaveLength(1);
    expect(texts[0]).toMatchObject({ page: [LONG, 'Then we sat down.', '• one\n• two'], question: 'What did you count?', day: '2025-01-01', paragraph: { key: 'Sittings/2025-01-01.md#^abc123', passage: `${LONG}\n\nThen we sat down.\n\n- one\n- two` } });
  });

  test('a long note is cut between paragraphs, and every paragraph is on one page', async () => {
    const blocks = Array.from({ length: 40 }, (_, i) => `${LONG} Number ${i}.`);
    const texts = await all({ 'Pieces/A.md': blocks.join('\n\n') });
    expect(texts.flatMap((t) => t.page).sort()).toEqual([...blocks].sort());
    for (const t of texts) expect(t.page.join(' ').split(' ').length).toBeLessThanOrEqual(220);
  });
});

describe('what is on the page', () => {
  test.each([
    ['See [[Pieces/River#Bed|the river]] and [[Pieces/River]].', 'See the river and River.'],
    ['It was **very _cold_** and ==late==, ~~no~~.', 'It was very cold and late, no.'],
    ['2*3*4 and a_name_here stay.', '2*3*4 and a_name_here stay.'],
    ['A [link](https://x.org) and a note[^1].', 'A link and a note.'],
    ['Rain %% later %% fell. ^abc123', 'Rain  fell.'],
    ['One\\\ntwo  \nthree', 'One\ntwo\nthree'],
    ['Under #home/kitchen we sat.', 'Under home/kitchen we sat.'],
    ['a < b and 5 > 3', 'a < b and 5 > 3'],
    ['<b>Bold</b> \\*star\\*', 'Bold *star*'],
    ['वह *बहुत* ठंडा था।', 'वह बहुत ठंडा था।'],
  ])('%j', (markdown, page) => { expect(pageOf(markdown)).toEqual([page]); });
  test('what has no words is not there', () => { expect(pageOf('![[a.png]]\n\n#home #river\n\nRain.')).toEqual(['Rain.']); });
});

describe('writing about it', () => {
  const NOTE = `${LONG} It was *cold*. ^abc123\n\nThen we sat down.\n`;
  async function setUp(note = NOTE, set: (v: ReturnType<typeof fakeVault>) => void = () => {}) {
    const v = fakeVault({ 'Pieces/A.md': note, 'Sittings/2026-03-31.md': '## Asked\n' });
    set(v);
    const said: string[] = [];
    const interview = new Interview({ app: v.app, settings: { ...DEFAULT_SETTINGS }, model: { available: false } } as never, { placeCursor: () => true, notice: (m) => { said.push(m); }, settle: async () => {}, leave: async () => {} });
    const text = await oldText(v.app, SHELVES, new Set(), null, mulberry32(1), NOW);
    if (!text) throw new Error('none');
    return { v, said, interview, text, sitting: v.file('Sittings/2026-03-31.md') };
  }

  test('the question and the whole text go into the daily note, and the old note keeps its bytes', async () => {
    for (const note of [NOTE, NOTE.replace(/\n/g, '\r\n')]) {
      const { v, interview, text, sitting } = await setUp(note);
      expect(await interview.refusesText(text)).toBeNull();
      expect(await interview.writeAbout(sitting, text, '  who  was thirsty? ')).toBe(true);
      expect(v.text(sitting.path)).toBe(`## Asked\n\n> [!ask] who was thirsty?\n> from [[Pieces/A#^abc123]]\n> > ${LONG} It was *cold*.\n> >\n> > Then we sat down.\n\n`);
      expect(v.text('Pieces/A.md')).toBe(note);
    }
  });

  test.each(['# The well\n', '---\ndate: 2020-01-01\n---\n', '# The well\n\n'])('a text directly below %j can be written about, with an id of its own and without', async (above) => {
    for (const id of ['', ' ^abc123']) {
      const { v, interview, text, sitting } = await setUp(`${above}${LONG}${id}\n\nThen we sat down.\n`);
      expect(await interview.refusesText(text)).toBeNull();
      expect(await interview.writeAbout(sitting, text, 'why?')).toBe(true);
      expect(v.text(sitting.path)).toContain(`> > ${LONG}\n>`);
    }
  });

  test('with no question of their own, the fixed one is asked', async () => {
    const { v, interview, text, sitting } = await setUp();
    await interview.writeAbout(sitting, text, ' ');
    expect(v.text(sitting.path)).toContain(`> [!ask] ${STRANGER_QUESTION}\n`);
  });

  test('a paragraph of it was changed meanwhile, or the note is gone: refused, and nothing is written', async () => {
    for (const change of [(v: ReturnType<typeof fakeVault>) => v.app.vault.process(v.file('Pieces/A.md'), (t) => t.replace('sat down', 'stood')), (v: ReturnType<typeof fakeVault>) => v.app.fileManager.trashFile(v.file('Pieces/A.md'))]) {
      const { v, interview, text, sitting } = await setUp();
      await change(v);
      expect(await interview.refusesText(text)).toMatch(/changed or deleted/);
      expect(await interview.writeAbout(sitting, text, 'why?')).toBe(false);
      expect(v.text(sitting.path)).toBe('## Asked\n');
    }
  });

  // The blocks as Obsidian gives them: no blank line stands between these (ids.mjs, 1.16.2).
  const ANSWER: [string, string] = ['paragraph', `${LONG} ^abc123`];
  test.each<[string, [string, string][]]>([
    ['a list below', [ANSWER, ['list', '- one\n- two']]],
    ['a heading below', [ANSWER, ['heading', '## Next']]],
    ['code above', [['code', '```\nx\n```'], ANSWER]],
    ['a rule above', [['thematicBreak', '***'], ANSWER]],
    ['a quote below, a comment above', [['comment', '%% c %%'], ANSWER, ['blockquote', '> said']]],
  ])('a finished answer with %s can be written about', async (_, blocks) => {
    let line = 0;
    const sections = blocks.map(([type, words]) => {
      const start = line;
      line += words.split('\n').length;
      return { type, ...(type === 'paragraph' ? { id: 'abc123' } : {}), position: { start: { line: start }, end: { line: line - 1 } } };
    });
    const answer = sections.find((x) => x.type === 'paragraph');
    const { v, interview, text, sitting } = await setUp(`${blocks.map((b) => b[1]).join('\n')}\n`, (vault) => {
      const { getFileCache } = vault.app.metadataCache;
      vault.app.metadataCache.getFileCache = (file) => file.path === 'Pieces/A.md' ? { sections, blocks: { abc123: { id: 'abc123', position: answer?.position } } } as never : getFileCache.call(vault.app.metadataCache, file);
    });
    expect(await interview.refusesText(text)).toBeNull();
    expect(await interview.writeAbout(sitting, text, 'why?')).toBe(true);
    expect(v.text(sitting.path)).toContain('> from [[Pieces/A#^abc123]]\n');
  });

  test('the model reads the whole text, and only when it is asked', async () => {
    const { v, text } = await setUp();
    const sent: string[] = [];
    const interview = new Interview({ app: v.app, settings: { ...DEFAULT_SETTINGS }, model: { available: true, composeRevisit: async (words: string) => { sent.push(words); return { questions: [], error: null }; } } } as never, {} as never);
    expect(sent).toEqual([]);
    await interview.offerFrom(text.paragraph, 'pointed');
    expect(sent).toEqual([text.page.join('\n\n')]);
  });

  test('what goes to the server is the page, and nothing that the page leaves out, also in the second try and when asked again', async () => {
    const note = `---\ntitle: SECRET title\ndate: 2023-04-05\npublisher: SECRET house\nphone: SECRET phone\n---\n# SECRET heading\n\n> [!ask] did SECRET you ever see the river rise that high before?\n> from [[Bank/SECRET#^b1]]\n\n${LONG} %%SECRET comment%% And [so on](https://SECRET.example/token) <!-- SECRET html --> with [[SECRET note|a friend]], <span title="SECRET tag">there</span>[^SECRET] ![SECRET alt](SECRET.png) ![[SECRET.png]] **now**. %%SECRET\n\nSECRET across%% ^abc123\n\nThen we sat down.\n`;
    const v = fakeVault({ 'Sittings/2023-04-05 SECRET day.md': note });
    const text = await oldText(v.app, SHELVES, new Set(), null, mulberry32(1), NOW);
    if (!text) throw new Error('none');
    const bodies: string[] = [];
    // The first reply asks again what the text answered, so there is a second try, which says why.
    const bad = 'Did you ever see the river rise that high before?';
    const cfg = { baseUrl: 'http://fake', model: 'fake', fetcher: async (_: string, init: { body?: string }) => {
      bodies.push(init.body ?? '');
      return { status: 200, text: JSON.stringify({ choices: [{ message: { content: JSON.stringify({ questions: [bad] }) } }] }) };
    } };
    const model = { available: true, composeRevisit: async (words: string, framing: string | null, asked: string[], voice: { stance: string; lens: string }) => ({ questions: await composeRevisit(cfg, words, framing, asked, voice), error: null }) };
    const interview = new Interview({ app: v.app, settings: { ...DEFAULT_SETTINGS }, model } as never, {} as never);
    for (let i = 0; i < 2; i++) await interview.offerFrom(text.paragraph, 'pointed');
    expect(bodies).toHaveLength(4);
    for (const body of bodies) {
      expect(body).not.toMatch(/SECRET|2023|Sitting|when and where/);
      const { messages } = JSON.parse(body) as { messages: { role: string; content: string }[] };
      expect(messages[1]?.content).toBe(`Something they wrote:\n\n${text.page.join('\n\n')}`);
    }
  });
});

describe('ids and what looks like one', () => {
  test('a square at the end of a line is no id; what ends a block is one, also on a line of its own', () => {
    expect(withoutIds('The field is 10 m ^2\nand the well is deep. ^abc123\n\nMore.\n\n^own1\n\nLast. ^x1\n- item ^i1\n- two ^i2')).toBe('The field is 10 m ^2\nand the well is deep.\n\nMore.\n\nLast.\n- item\n- two');
    expect(pageOf('It is 10 m ^2\nwide.\n\n^abc123\n\nMore.')).toEqual(['It is 10 m ^2\nwide.', 'More.']);
  });
});
