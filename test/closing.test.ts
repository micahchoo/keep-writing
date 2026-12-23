// The Closing: the two moves at the end of a Sitting. Run by the Interview
// once an answer is linked, so a Bank entry's Role never reaches the callout
// parser (see the header of src/asks.ts).

import { describe, expect, test } from 'bun:test';
import { runClosing } from '../src/closing';
import { parseRef } from '../src/refs';
import { fakeVault } from './fake-vault';

const SITTING = 'Sittings/2026-09-15.md';
const ANSWER = { path: 'Sittings/2026-09-15', blockId: 'a1' };

/** A Bookmark's place is kept in the Sitting it was answered in, whatever the day is `about`. */
const vault = (about = 'about: "[[Blender]]"\n') =>
  fakeVault({
    [SITTING]: `---\n${about}---\n\n## Asked\n\nThe hips broke. ^a1\n`,
    'Domains/Blender.md': '---\ngathers: [blender]\n---\n\nI rig badly.\n',
    'me.md': '---\ntitle: me\n---\n\nThe self.\n',
    'Bank/closing.md':
      '---\nkind: bank\n---\n\n- where should we pick up? #register/intention #role/bookmark ^bm1\n- what did we not touch today? #register/general-event #role/door ^dr1\n',
    // A Role is declared on the ENTRY, never by the file it sits in.
    'Bank/craft.md':
      '---\nkind: bank\n---\n\n- what did you make? #register/episode ^b1\n- where were we? #register/intention #role/bookmark ^b2\n',
  });

const ref = (text: string) => parseRef(text) as { path: string; blockId?: string };
const run = async (v: ReturnType<typeof vault>, source: string) =>
  (await runClosing(v.app, v.file(SITTING), ref(source), ANSWER, 'Bank')).role;

/** The place in the Sitting, without the moment it was left. */
const left = (v: ReturnType<typeof vault>) => ((v.frontmatter(SITTING)['return-to'] ?? []) as string[]).filter((_, i) => i !== 1);

describe('the Closing', () => {
  test('a Bookmark leaves its place in the Sitting, and writes no other note', async () => {
    const v = vault();
    expect(await run(v, 'Bank/closing#^bm1')).toBe('bookmark');
    expect(left(v)).toEqual(['[[Sittings/2026-09-15#^a1|The hips broke.]]', 'waiting']);
    expect(v.writes.map((w) => w.path)).toEqual([SITTING]);
  });

  test('with no Target it is the same', async () => {
    const v = vault('');
    expect(await run(v, 'Bank/closing#^bm1')).toBe('bookmark');
    expect(left(v)).toEqual(['[[Sittings/2026-09-15#^a1|The hips broke.]]', 'waiting']);
  });

  test('an open door is an ordinary answer: the move is named, nothing is written', async () => {
    const v = vault();
    expect(await run(v, 'Bank/closing#^dr1')).toBe('door');
    expect(v.writes).toHaveLength(0);
  });

  test('an ordinary Bank question is no Closing move at all', async () => {
    const v = vault();
    expect(await run(v, 'Bank/craft#^b1')).toBeNull();
    expect(v.writes).toHaveLength(0);
  });

  test('a paragraph source is no Closing move: only a Bank entry carries a Role', async () => {
    const v = vault();
    expect(await run(v, 'Domains/Blender')).toBeNull();
    expect(v.writes).toHaveLength(0);
  });

  test('a Bookmark kept outside closing.md still runs: the Role is on the entry', async () => {
    const v = vault();
    expect(await run(v, 'Bank/craft#^b2')).toBe('bookmark');
    expect(left(v)).toEqual(['[[Sittings/2026-09-15#^a1|The hips broke.]]', 'waiting']);
  });
});
