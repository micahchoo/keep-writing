// A place to return to: left in any note, found again by its words or its id,
// offered by the next sitting until it is taken or dropped.

import { describe, expect, test } from 'bun:test';
import { closePlace, cursorAt, excerptOf, isRested, leavePlace, momentOf, spotAt, waitingPlace } from '../src/place';
import type { Place } from '../src/place';
import { PlaceNotice, Typing, isTodaysNote, whenLeft } from '../src/place-offer';
import { readProperties } from '../src/properties';
import { fakeVault } from './fake-vault';
import type { FakeVault } from './fake-vault';

const NOTE = 'Shed/The shed.md';
const LATCH = 'The latch was always cold, and she said nothing about it.';
const BODY = `# The shed\n\nIt stood by the wall.\n\n${LATCH}\n\n- a key\n- a stamp\n`;
const at = (text: string, words: string) => text.split('\n').findLastIndex((l) => l.includes(words));
const leave = (v: FakeVault, path: string, words: string, own: string | null = null, when = '2026-03-01T10:00:00Z') =>
  leavePlace(v.app, v.file(path), v.text(path), at(v.text(path), words), own, new Date(when));
const waiting = (v: FakeVault, sitting?: string) => waitingPlace(v.app, sitting ? v.file(sitting) : null, 'Sittings');
const lineOf = (text: string, place: Place) => text.split('\n')[cursorAt(text, place)?.line ?? -1];

describe('leaving', () => {
  test('one press, in a vault with none of our notes: kept in the note itself, and no other byte changes', async () => {
    const v = fakeVault({ [NOTE]: BODY });
    await leave(v, NOTE, 'latch');
    expect(v.text(NOTE)).toEndWith(`---\n${BODY}`);
    expect(v.writes.map((w) => w.path)).toEqual([NOTE]);
    const found = await waiting(v);
    expect(found).toMatchObject({ says: LATCH, there: true, place: { words: null, state: 'waiting' } });
    expect(found?.paragraph?.text).toBe(LATCH);
  });

  test('in their own words, exactly', async () => {
    for (const words of ['her "hands": # on [[the latch|it]]', 'दरवाज़ा, फिर माँ', 'one\ntwo', ' a ', '12']) {
      const v = fakeVault({ [NOTE]: BODY });
      await leave(v, NOTE, 'latch', words);
      expect((readProperties(v.text(NOTE))['return-to'] as string[])[3]).toBe(words);
    }
  });

  test('an empty note takes words, and one press there says that nothing is written', async () => {
    const v = fakeVault({ 'New.md': '' });
    await expect(leavePlace(v.app, v.file('New.md'), '', 0, null)).rejects.toThrow('Nothing is written here yet');
    expect(v.writes).toHaveLength(0);
    await leavePlace(v.app, v.file('New.md'), '', 0, 'begin with the key');
    expect(await waiting(v)).toMatchObject({ says: 'begin with the key', there: true });
  });

  test('a second press at one paragraph keeps the words of the first; elsewhere it is a new place', async () => {
    const v = fakeVault({ [NOTE]: BODY });
    await leave(v, NOTE, 'latch', 'her hands');
    await leave(v, NOTE, 'latch');
    expect((await waiting(v))?.says).toBe('her hands');
    await leave(v, NOTE, 'wall');
    expect((await waiting(v))?.says).toBe('It stood by the wall.');
  });

  test('words written for an earlier place are never lost, however the next one is left', async () => {
    const v = fakeVault({ [NOTE]: BODY });
    const words = () => (readProperties(v.text(NOTE))['return-to'] as string[]).slice(3);
    await leave(v, NOTE, 'latch', 'her hands');
    expect((await leave(v, NOTE, 'wall')).earlier).toEqual(['her hands']);
    expect((await waiting(v))?.says).toBe('It stood by the wall.');
    expect(words()).toEqual(['', 'her hands']);
    await leave(v, NOTE, 'wall', 'the wall');
    await leave(v, NOTE, 'wall', 'the wall, white');
    expect(words()).toEqual(['the wall, white', 'her hands', 'the wall']);
    const found = await waiting(v);
    expect(found?.says).toBe('the wall, white');
    await closePlace(v.app, (found as NonNullable<typeof found>).place, 'taken');
    await leave(v, NOTE, 'latch');
    expect(words()).toEqual(['', 'her hands', 'the wall', 'the wall, white']);
  });

  test('after a place from a device whose clock is fast, the one left now is the newest', async () => {
    for (const state of ['waiting', 'taken'] as const) {
      const v = fakeVault({ [NOTE]: BODY, 'New.md': 'A new start.\n' });
      const fast = await leave(v, NOTE, 'latch', null, '2026-04-01T10:00:00Z');
      if (state === 'taken') await closePlace(v.app, fast, state);
      await leave(v, 'New.md', 'new', null, '2026-03-01T10:00:00Z');
      expect((await waiting(v))?.says).toBe('A new start.');
    }
  });

  test('a property of that name that is not a place is the person\'s', async () => {
    const text = `---\nreturn-to: the library\n---\n${BODY}`;
    const v = fakeVault({ [NOTE]: text });
    await expect(leave(v, NOTE, 'latch')).rejects.toThrow('already has a property named return-to');
    expect(v.text(NOTE)).toBe(text);
  });

  test('properties that cannot be read: nothing is written', async () => {
    const text = `---\ntitle: "The shed\ntags: [a\n---\n${BODY}`;
    const v = fakeVault({ [NOTE]: text });
    await expect(leave(v, NOTE, 'latch')).rejects.toThrow('cannot be read');
    expect(v.text(NOTE)).toBe(text);
  });

  test('a write that did not reach the disk is not called left', async () => {
    const v = fakeVault({ [NOTE]: BODY });
    v.app.vault.process = async (_f, change) => change(BODY);
    await expect(leave(v, NOTE, 'latch')).rejects.toThrow('was not saved');
    v.app.vault.process = () => Promise.reject(new Error('EROFS: read-only file system'));
    await expect(leave(v, NOTE, 'latch')).rejects.toThrow('The shed could not be saved: EROFS');
  });
});

describe('where the cursor points', () => {
  const doc = '---\na: 1\n---\n## Asked\n\n> [!ask] which key?\n> from [[Bank/lab#^b1]]\n\nA brass key. ^k1\n\n\nTea\n\nTea\n\n---\n\n```\ncode\n\nmore\n```\n^c1\n\n\n';
  test.each([
    [1, 'Asked'], [4, 'Asked'], [5, 'which key?'], [7, 'which key?'], [8, 'A brass key.'], [10, 'A brass key.'], [99, '``` code more ```'],
  ])('line %i is at %j', (line, excerpt) => {
    expect(spotAt(doc, line)?.excerpt).toBe(excerpt);
  });
  test('an id of the person is used; the same words twice are told apart', () => {
    expect(spotAt(doc, 8)?.id).toBe('k1');
    expect(spotAt(doc, 99)?.id).toBe('c1');
    for (const line of [11, 13]) expect(cursorAt(doc, spotAt(doc, line) as Place)?.line).toBe(line);
  });
  test('typing goes on from the words, before an id; at an answered question, from its answer', () => {
    expect(cursorAt(doc, spotAt(doc, 8) as Place)).toEqual({ line: 8, ch: 'A brass key.'.length });
    const asked = doc.slice(0, doc.indexOf('Tea'));
    expect(cursorAt(asked, spotAt(asked, 5) as Place)).toEqual({ line: 8, ch: 'A brass key.'.length });
  });
  test('an excerpt is cut between words and cannot end its own link', () => {
    expect(excerptOf('See [[Shed|the shed]] and [[Key]] | [x]')).toBe('See the shed and Key x');
    expect(excerptOf('word '.repeat(60)).length).toBeLessThanOrEqual(161);
    expect(excerptOf('🔑'.repeat(200))).toBe(`${'🔑'.repeat(160)}…`);
  });
});

describe('what is typed at a place', () => {
  /** The note after someone goes to the place at `line` and types ZZZ. */
  const typed = (text: string, line: number, spot = spotAt(text, line)): string => {
    const at = cursorAt(text, spot as Place) as NonNullable<ReturnType<typeof cursorAt>>;
    const lines = text.split('\n');
    if (at.room) lines[at.room.line] += '\n'.repeat(at.room.lines);
    const made = lines.join('\n').split('\n');
    const old = made[at.line] ?? 'NO SUCH LINE';
    made[at.line] = `${old.slice(0, at.ch)}ZZZ${old.slice(at.ch)}`;
    return made.join('\n');
  };
  const CLOSED = {
    quote: '> a quote here', lazy: '> a quote here\ngoes on', callout: '> [!note] Hi there\n> body', ask: '> [!ask] which key?\n> from [[Bank/lab#^b1]]',
    code: '```js\nlet a = 1;\n\nlet b = 2;\n```', tilde: '~~~~\n```\nx\n~~~\n~~~~', math: '$$\na = b\n$$', math1: '$$a = b$$', comment: '%%\nhidden\n\nmore\n%%', comment1: '%% hidden %%',
    table: '| a | b |\n|---|---|\n| 1 | 2 |', bareTable: 'a | b\n--|--\n1 | 2', tableId: '| a | b |\n|---|---|\n| 1 | 2 |\n\n^t1', heading: '## The shed', underlined: 'The shed\n---', html: '<div>\nwords\n</div>',
  };
  const OPEN = { para: 'One line here.', two: 'One line\nand another.', list: '- one\n- two', nested: '- one\n  - deep in', task: '- [ ] one', withId: 'One line here. ^mine' };
  const NEXT = { ...CLOSED, ...OPEN, rule: '---' };
  for (const [kind, block] of Object.entries(CLOSED)) {
    test(`under a ${kind}, a paragraph of its own, whatever comes next`, () => {
      for (const before of ['', 'Before.\n\n']) {
        const line = before ? 2 : 0;
        for (const end of ['', '\n', '\n\n', '\n\n\n\n']) expect(typed(before + block + end, line)).toMatch(/\n\nZZZ(?:\n|$)/);
        for (const [what, next] of Object.entries(NEXT)) {
          // Anything else under a question is its answer.
          if (kind === 'ask' && !/^(?:ask|heading)$/.test(what)) continue;
          for (const gap of ['\n\n', '\n\n\n', '\n\n\n\n']) {
            const text = typed(before + block + gap + next + '\n', line);
            expect(text).toStartWith(`${before}${block}\n\nZZZ\n\n`);
            expect(text.trimEnd()).toEndWith(`\n\n${next}`);
          }
        }
        for (const next of ['# Next', '```\nx\n```', '- one']) {
          if ((kind === 'ask' && next !== '# Next') || kind === 'math' || kind === 'comment' || kind === 'html') continue;
          expect(typed(`${before}${block}\n${next}\n`, line)).toBe(`${before}${block}\n\nZZZ\n\n${next}\n`);
        }
      }
    });
  }
  test.each(Object.entries(OPEN))('in a %s, on the end of it', (kind, block) => {
    const last = block.split('\n').length - 1;
    for (const next of ['', ...Object.values(NEXT)]) {
      const text = typed(`${block}\n\n${next}\n`, kind === 'two' ? 0 : last);
      expect(text).toBe(`${kind === 'withId' ? 'One line here.ZZZ ^mine' : `${block}ZZZ`}\n\n${next}\n`);
    }
  });
  test('a room that is there already is used, and nothing is written', () => {
    const asked = '## Asked\n\n> [!ask] which key?\n> from [[Bank/lab#^b1]]\n\n\n';
    expect(cursorAt(asked, spotAt(asked, 2) as Place)).toEqual({ line: 5, ch: 0 });
  });
  test('the paragraph gone, or a place with words alone: a new paragraph at the end', () => {
    const none = { id: null, excerpt: '' };
    expect(typed('One.', 0, none)).toBe('One.\n\nZZZ');
    expect(typed('One.\n\n---\n', 0, none)).toBe('One.\n\n---\n\nZZZ');
    expect(typed('', 0, none)).toBe('ZZZ');
    expect(typed('---\na: 1\n---\n', 0, none)).toBe('---\na: 1\n---\nZZZ');
    expect(typed('---\na: 1\n---', 0, none)).toBe('---\na: 1\n---\nZZZ');
  });
});

describe('found again', () => {
  const spot = spotAt(BODY, at(BODY, 'latch')) as Place;
  test.each([
    ['lines added above', `new\n\nmore\n\n${BODY}`],
    ['written on', BODY.replace(LATCH, `${LATCH} Then the light went.`)],
    ['words put before it', BODY.replace(LATCH, `That winter it changed. ${LATCH}`)],
    ['a word changed', BODY.replace('always cold', 'often cold')],
    ['moved to the end', `${BODY.replace(`${LATCH}\n\n`, '')}\n${LATCH}`],
    ['given an id', BODY.replace(LATCH, `${LATCH} ^zz1`)],
    ['CRLF', BODY.replace(/\n/g, '\r\n')],
  ])('%s', (_, text) => {
    expect(lineOf(text, spot)).toContain('she said nothing');
  });
  test('gone is gone, not the nearest thing', () => {
    expect(cursorAt(BODY.replace(LATCH, 'The latch was new.'), spot)).toBeNull();
    expect(cursorAt('', spot)).toBeNull();
    expect(cursorAt('Yesterday.\n', spotAt('Yes.', 0) as Place)).toBeNull();
  });
  test('Hindi words are words', () => {
    const text = 'दरवाज़ा हमेशा ठंडा था और माँ चुप थीं';
    expect(lineOf(`पहला\n\n${text}, फिर बारिश\n`, spotAt(text, 0) as Place)).toStartWith('दरवाज़ा');
  });

  test('a long text in a script without spaces, written on', () => {
    const text = '门闩在冬天总是冰冷的我记得叔叔的手'.repeat(12);
    expect(lineOf(`前\n\n${text}还有灯\n`, spotAt(text, 0) as Place)).toStartWith('门闩');
  });

  test('the paragraph gone: the words are still there', async () => {
    const v = fakeVault({ [NOTE]: BODY });
    await leave(v, NOTE, 'latch', 'her hands');
    await v.app.vault.process(v.file(NOTE), (t) => t.replace(`${LATCH}\n\n`, ''));
    expect(await waiting(v)).toMatchObject({ says: 'her hands', there: false, paragraph: null });
  });

  test('the note renamed with its links not updated, and another note now under its old name', async () => {
    const v = fakeVault({ [NOTE]: BODY });
    await leave(v, NOTE, 'latch');
    const w = fakeVault({ 'Old/Barn.md': v.text(NOTE), [NOTE]: 'Another shed.\n' });
    expect((await waiting(w))?.file.path).toBe('Old/Barn.md');
  });
});

describe('one place waits: the newest', () => {
  const two = async () => {
    const v = fakeVault({ [NOTE]: BODY, 'Sittings/2026-03-02.md': 'Older.\n', 'Sittings/2026-03-09.md': '## Asked\n' });
    await leave(v, 'Sittings/2026-03-02.md', 'Older', null, '2026-03-01T23:30:00-05:00');
    await leave(v, NOTE, 'latch', null, '2026-03-02T12:00:00+05:30');
    return v;
  };
  test.each(['taken', 'dropped'] as const)('%s, it is not offered again, and an older one does not come forward', async (state) => {
    const v = await two();
    const found = await waiting(v);
    expect(found?.file.path).toBe(NOTE);
    await closePlace(v.app, (found as NonNullable<typeof found>).place, state);
    expect(await waiting(v)).toBeNull();
    expect((v.frontmatter(NOTE)['return-to'] as string[])[2]).toBe(state);
  });
  test('closing what another device replaced leaves the new one waiting', async () => {
    const v = await two();
    const found = await waiting(v);
    await leave(v, NOTE, 'wall', null, '2026-03-05T10:00:00Z');
    await closePlace(v.app, (found as NonNullable<typeof found>).place, 'dropped');
    expect((await waiting(v))?.says).toBe('It stood by the wall.');
  });
  test('a copy of the note does not bring a closed place back', async () => {
    const v = await two();
    const w = fakeVault({ [NOTE]: v.text(NOTE), 'Shed/The shed 1.md': v.text(NOTE) });
    await closePlace(w.app, ((await waiting(w)) as { place: Place }).place, 'taken');
    expect(await waiting(w)).toBeNull();
  });
  test('a day spent on one note opens at that note\'s place first', async () => {
    const day = '---\nabout: "[[The shed]]"\n---\n';
    const v = fakeVault({ [NOTE]: BODY, 'Sittings/a.md': `${day}The first day.\n`, 'Sittings/b.md': 'Another thing.\n', 'Sittings/c.md': day });
    await leave(v, 'Sittings/a.md', 'first', null, '2026-03-01T10:00:00Z');
    await leave(v, 'Sittings/b.md', 'Another', null, '2026-03-02T10:00:00Z');
    expect((await waiting(v, 'Sittings/c.md'))?.says).toBe('The first day.');
    expect((await waiting(v))?.says).toBe('Another thing.');
  });
});

describe('a bookmark from 0.9.0', () => {
  const old = () => fakeVault({ 'me.md': '---\n# mine\nnext: "[[Sittings/2026-02-20#^y1]]"\nmood: ok\n---\nMe.\n', 'Sittings/2026-02-20.md': 'The shed again. ^y1\n', [NOTE]: BODY });
  test('is found, until a newer place is left', async () => {
    const v = old();
    expect(await waiting(v)).toMatchObject({ says: 'The shed again.', place: { old: true } });
    await leave(v, NOTE, 'latch');
    expect((await waiting(v))?.says).toBe(LATCH);
  });
  test('taken or dropped, only its own property goes', async () => {
    const v = old();
    await closePlace(v.app, ((await waiting(v)) as { place: Place }).place, 'dropped');
    expect(v.text('me.md')).toBe('---\n# mine\nmood: ok\n---\nMe.\n');
    expect(await waiting(v)).toBeNull();
  });
});

describe('a bookmark from 0.9.0, further', () => {
  const LINK = '"[[Sittings/2026-02-20#^y1]]"';
  const old = (next: string) => fakeVault({ 'me.md': `---\n${next}mood: ok\n---\nMe.\n`, 'Sittings/2026-02-20.md': 'The shed again. ^y1\n' });
  test.each([[`next:\n  - ${LINK}\n`, ''], [`next: [${LINK}]\n`, ''], [`next:\n  - ${LINK}\n  - "mine"\n`, 'next:\n  - "mine"\n']])('stored as %j, it is dropped and not offered again', async (next, left) => {
    const v = old(next);
    await closePlace(v.app, ((await waiting(v)) as { place: Place }).place, 'dropped');
    expect(v.text('me.md')).toBe(`---\n${left}mood: ok\n---\nMe.\n`);
    expect(await waiting(v)).toBeNull();
  });
  test('its day is the day of its note, on the owner\'s own clock', async () => {
    const found = await waiting(old(`next: ${LINK}\n`));
    expect(Date.parse(found?.place.left ?? '')).toBe(new Date(2026, 1, 20).getTime());
  });
});

describe('when it is offered', () => {
  const now = new Date(2026, 2, 5, 16, 0);
  const place = (ms: number) => ({ left: momentOf(new Date(now.getTime() - ms)) }) as Place;
  test('the moment is written with its offset and reads back as the same second', () => {
    expect(Date.parse(momentOf(now))).toBe(now.getTime());
  });
  test('not in the sitting it was left in; later that day it is', () => {
    expect(isRested(place(29 * 60_000), now)).toBe(false);
    expect(isRested(place(31 * 60_000), now)).toBe(true);
  });
  test('when it was left, in a person\'s words', () => {
    expect(whenLeft(momentOf(new Date(2026, 2, 5, 9)), now)).toBe('today');
    expect(whenLeft(momentOf(new Date(2026, 2, 4, 23, 59)), now)).toBe('yesterday');
    expect(whenLeft('1970-01-01T00:00:00Z', now)).toBe('');
    // From a device whose clock is fast, or left here after one: nobody knows.
    expect(whenLeft(momentOf(new Date(2026, 3, 1)), now)).toBe('');
  });
  test('not while they write in today\'s note or in the note that holds it; half an hour after, it is', () => {
    const typing = new Typing();
    const minute = 60_000;
    typing.in('today.md', 100 * minute);
    expect(typing.goesOn(['today.md', 'shed.md'], 129 * minute)).toBe(true);
    expect(typing.goesOn(['today.md', 'shed.md'], 130 * minute)).toBe(false);
    expect(typing.goesOn(['shed.md'], 101 * minute)).toBe(false);
    expect([129, 130, 160].map((m) => typing.back(m * minute))).toEqual([false, false, true]);
  });
  test('a new title is typed in the note it renames', () => {
    const typing = new Typing();
    typing.in('today.md', 0);
    typing.renamed('today.md', 'today, late.md');
    expect(typing.goesOn(['today, late.md'], 60_000)).toBe(true);
    expect(typing.goesOn(['today.md'], 60_000)).toBe(false);
  });
  test('once a day for one place, on three days; a new place starts again', () => {
    let held: unknown = null;
    const offer = new PlaceNotice({ loadLocalStorage: () => held, saveLocalStorage: (_: string, v: unknown) => { held = v; } } as never);
    expect(offer.allows('a', now)).toBe(true);
    held = { left: 'a', days: ['2026-03-05'] };
    expect(offer.allows('a', now)).toBe(false);
    expect(offer.allows('b', now)).toBe(true);
    held = { left: 'a', days: ['2026-03-03', '2026-03-04'] };
    expect(offer.allows('a', now)).toBe(true);
    held = { left: 'a', days: ['2026-03-02', '2026-03-03', '2026-03-04'] };
    expect(offer.allows('a', now)).toBe(false);
  });
  test('today\'s note, by its name or by the day it was made', () => {
    const v = fakeVault({});
    const file = (path: string, ctime: Date) => ({ path, basename: path.replace(/^.*\/|\.md$/g, ''), extension: 'md', stat: { ctime: ctime.getTime() } }) as never;
    const old = new Date(2020, 1, 1);
    expect(isTodaysNote(v.app, file('Sittings/2026-03-05.md', old), 'Sittings', now)).toBe(true);
    expect(isTodaysNote(v.app, file('Sittings/Thursday.md', now), 'Sittings', now)).toBe(true);
    expect(isTodaysNote(v.app, file('Sittings/2026-03-04.md', now), 'Sittings', now)).toBe(false);
    expect(isTodaysNote(v.app, file('Shed/x.md', now), 'Sittings', now)).toBe(false);
  });
  test('a note without a day in its name is not today\'s where the others have one: it can be an old day that was renamed', () => {
    const v = fakeVault({ 'Sittings/2026-03-03.md': 'Rain.', 'Sittings/new name.md': 'Fog.' });
    const made = { ...v.file('Sittings/new name.md'), stat: { ctime: now.getTime() } } as never;
    expect(isTodaysNote(v.app, made, 'Sittings', now)).toBe(false);
  });
  test('a day in the form that the Daily notes plugin is set to counts', () => {
    const v = fakeVault({ 'Sittings/5 March 2026.md': 'Rain.', 'Sittings/4 March 2026.md': 'Fog.' });
    Object.assign(v.app, { internalPlugins: { getPluginById: (id: string) => (id === 'daily-notes' ? { enabled: true, instance: { options: { folder: 'Sittings', format: 'D MMMM YYYY' } } } : null) } });
    const made = (path: string) => ({ ...v.file(path), stat: { ctime: now.getTime() } }) as never;
    expect(isTodaysNote(v.app, made('Sittings/5 March 2026.md'), 'Sittings', now)).toBe(true);
    expect(isTodaysNote(v.app, made('Sittings/4 March 2026.md'), 'Sittings', now)).toBe(false);
  });
});
