// The Interview, driven through its own interface: one Sitting's worth.
//
// Every fixture here holds exactly ONE drawable source unless the test is
// about several, so a draw is deterministic without the Interview having to
// take a random seam it would never use in the vault.

import { describe, expect, spyOn, test } from 'bun:test';
import { parseAsks } from '../src/asks';
import { Refused } from '../src/refusal';
import type { Ask } from '../src/asks';
import type { Composed, Model, RevisitCandidate, SectionText } from '../src/model';
import { Interview, dayStamp, matchShelf } from '../src/interview';
import { loadBank } from '../src/bank';
import type { InterviewHost, KeptAnswer, Picked } from '../src/interview';
import type { Paragraph } from '../src/paragraphs';
import type { SectionText as Section } from '../src/model';
import { CRAFT_LENS, FOLLOW_UP_LENS, INVITATION_LENS, STANCE } from '../src/lens';
import { DEFAULT_SETTINGS } from '../src/settings';
import { virtualId } from '../src/refs';
import { fakeVault, sequence } from './fake-vault';
import type { VaultHooks } from './fake-vault';

// ---------------------------------------------------------------------------
// The two adapters the Interview needs

interface Plan {
  revisit?: RevisitCandidate[];
  invitation?: RevisitCandidate[];
  followUps?: string[];
  summary?: string[];
  headings?: string[];
  /**
   * What the call failed with. A model that is AVAILABLE and reached, whose
   * exchange did not happen — a 404 on the model id, a timeout, a reply cut
   * off mid-budget. Distinct from composing nothing, which is `plan` left
   * empty and is the model declining.
   */
  error?: string;
}

function recordingModel(plan: Plan = {}) {
  const seen = {
    revisit: [] as { paragraph: string; framing: string | null; asked: string[]; lens: string; stance: string }[],
    invitation: [] as { paragraph: string; asked: string[]; lens: string }[],
    followUp: [] as { question: string; answer: string; earlier: Section[]; asked: string[]; target: string; lens: string; stance: string }[],
    summary: [] as SectionText[][],
    headings: [] as SectionText[][],
  };
  // Mirrors createModel: a call that composed something has no error, whatever
  // failed on the way.
  const composed = <T>(questions: T[]): Composed<T> => ({
    questions,
    error: questions.length > 0 ? null : plan.error ?? null,
  });
  const model: Model = {
    available: true,
    reason: '',
    composeRevisit: async (paragraph, framing, asked, { lens, stance }) => {
      seen.revisit.push({ paragraph, framing, asked, lens, stance });
      return composed(plan.revisit ?? []);
    },
    composeInvitation: async (paragraph, asked, lens) => {
      seen.invitation.push({ paragraph, asked, lens });
      return composed(plan.invitation ?? []);
    },
    composeFollowUps: async (question, answer, earlier, asked, target, { lens, stance }) => {
      seen.followUp.push({ question, answer, earlier, asked, target, lens, stance });
      return composed(plan.followUps ?? []);
    },
    summarize: async (sections) => {
      seen.summary.push(sections);
      return composed(plan.summary ?? []);
    },
    suggestHeadings: async (sections) => {
      seen.headings.push(sections);
      return composed(plan.headings ?? []);
    },
  };
  return { model, seen };
}

const OFF: Model = {
  available: false,
  reason: 'model switched off in settings',
  composeRevisit: async () => ({ questions: [], error: null }),
  composeInvitation: async () => ({ questions: [], error: null }),
  composeFollowUps: async () => ({ questions: [], error: null }),
  summarize: async () => ({ questions: [], error: null }),
  suggestHeadings: async () => ({ questions: [], error: null }),
};

/** Keep an answer and ask what follows, as a press does when nothing stands in line. */
async function markAt(interview: Interview, picked: Picked) {
  const answer = await interview.mark(picked);
  return answer && { answer, ...(await interview.followUps(answer, [])) };
}

function open(notes: Record<string, string>, model: Model = OFF, hooks: VaultHooks = {}) {
  const v = fakeVault(notes, hooks);
  const surface = {
    cursors: [] as { path: string; line: number }[],
    notices: [] as string[],
    /** Whether the owner is looking at the note an Ask lands in. */
    landing: true,
    /** What the owner has typed that Obsidian has not saved yet; `settle` saves it. */
    unsaved: null as (() => Promise<unknown>) | null,
  };
  const host: InterviewHost = {
    app: v.app,
    // The folders this test vault keeps writing in. The shipped default names
    // only the Sittings folder; every fixture here that holds a Piece says so.
    settings: { ...DEFAULT_SETTINGS, writingFolders: ['Sittings', 'Pieces'] },
    model,
  };
  const interview = new Interview(host, {
    placeCursor: (file, find) => {
      if (!surface.landing) return false;
      const line = find(v.text(file.path));
      if (line === null) return false;
      surface.cursors.push({ path: file.path, line });
      return true;
    },
    notice: (message) => surface.notices.push(message),
    leave: async () => {},
    settle: async () => {
      await surface.unsaved?.();
      surface.unsaved = null;
    },
  });
  return { v, interview, surface, host };
}

const asksIn = (v: ReturnType<typeof fakeVault>, path: string): Ask[] => parseAsks(v.text(path));

// ---------------------------------------------------------------------------
// Fixtures: one drawable source each

const TODAY = 'Sittings/2026-09-15.md';
const EMPTY_SITTING = '---\n---\n\n## Asked\n\n';

const bankOnly = () => ({
  [TODAY]: EMPTY_SITTING,
  'Bank/craft.md': '---\nkind: bank\n---\n\n- what did you make? #register/episode ^b1\n',
});

const PARAGRAPH = 'I rig characters badly and the hips always break when the walk cycle turns a corner.';

/** One drawable paragraph, in the only two shelves the jar has: a Piece. */
const paragraphOnly = () => ({
  [TODAY]: EMPTY_SITTING,
  'Pieces/rigging.md': `---\ntitle: Rigging\nstatus: published\ndate: 2021-03-04\n---\n\n${PARAGRAPH} ^p-001\n`,
  'Lenses/craft.md': '---\nkind: lens\n---\n\nAsk for a time it went wrong.\n',
  'Lenses/invitation.md': '---\nkind: lens\n---\n\nThe paragraph is a seed, not a subject.\n',
});

const ANSWERED = 'The hips broke because I weighted the pelvis to the wrong bone entirely.';

/** Yesterday's Sitting holds one answered block; today's is the one being drawn for. */
const sittingBlock = () => ({
  [TODAY]: EMPTY_SITTING,
  'Sittings/2026-09-14.md': [
    '---',
    'answers:',
    '  - "[[Bank/craft#^b1]]"',
    '---',
    '',
    '## Asked',
    '',
    '> [!ask] what broke in the rig?',
    '> from [[Bank/craft#^b1]]',
    '',
    `${ANSWERED} ^y1`,
    '',
  ].join('\n'),
  'Bank/craft.md': '---\nkind: bank\n---\n\n- what broke in the rig? #register/episode ^b1\n',
});

/** The one paragraph a draw found, for the tests that go on to compose about it. */
async function drawnParagraph(interview: Interview, sitting: Parameters<Interview['draw']>[0]): Promise<Paragraph> {
  const { drawn } = await interview.draw(sitting);
  const source = drawn[0]?.source;
  if (!source || source.kind !== 'paragraph') throw new Error('fixture drew no paragraph');
  return source;
}

// ---------------------------------------------------------------------------

describe('the draw', () => {
  test('reports what the two jars held', async () => {
    const { v, interview } = open(bankOnly());
    const drawing = await interview.draw(v.file(TODAY));
    expect(drawing.drawn).toHaveLength(1);
    expect(drawing.drawn[0]?.source.kind).toBe('question');
    expect(drawing.jars).toEqual({ questions: 1, paragraphs: 0 });
    expect(drawing.target).toBeNull();
  });

  // Several at once is what lets Escape be the refusal: no `skipped` set has
  // to outlive the choosing.
  test('several at once, and never the same source twice', async () => {
    const { v, interview } = open({
      [TODAY]: EMPTY_SITTING,
      'Bank/craft.md':
        '---\nkind: bank\n---\n\n- one? #register/episode ^b1\n- two? #register/episode ^b2\n- three? #register/episode ^b3\n',
    });
    const { drawn } = await interview.draw(v.file(TODAY), 3);
    expect(new Set(drawn.map((d) => d.source.key)).size).toBe(3);
  });

  test('asking for more than there is hands back what there is', async () => {
    const { v, interview } = open(bankOnly());
    expect((await interview.draw(v.file(TODAY), 8)).drawn).toHaveLength(1);
  });

  test('a Target is read off the Sitting and narrows the jar to that note', async () => {
    const notes = paragraphOnly();
    notes[TODAY] = '---\nabout: "[[Pieces/rigging]]"\n---\n\n## Asked\n\n';
    const { v, interview } = open(notes);
    const drawing = await interview.draw(v.file(TODAY));
    expect(drawing.target).toBe('rigging');
    expect(drawing.jars.questions).toBe(0);
    expect(drawing.drawn[0]?.source.kind).toBe('paragraph');
  });

  test('accepting writes the Ask, cites its source, and puts the cursor under it', async () => {
    const { v, interview, surface } = open(bankOnly());
    const sitting = v.file(TODAY);
    const { drawn } = await interview.draw(sitting);
    await interview.accept(sitting, drawn[0] as (typeof drawn)[number]);

    const asks = asksIn(v, TODAY);
    expect(asks).toHaveLength(1);
    expect(asks[0]?.question).toBe('what did you make?');
    expect(asks[0]?.sourceRef).toBe('Bank/craft#^b1');
    // The cursor waits inside the answer's own range, under the callout.
    const at = surface.cursors.at(-1) as { path: string; line: number };
    expect(at.path).toBe(TODAY);
    expect(at.line).toBeGreaterThanOrEqual(asks[0]?.answer.start as number);
    expect(at.line).toBeLessThan(asks[0]?.answer.end as number);
  });

  test('a question already asked in this Sitting never comes back', async () => {
    const { v, interview } = open(bankOnly());
    const sitting = v.file(TODAY);
    const { drawn } = await interview.draw(sitting);
    await interview.accept(sitting, drawn[0] as (typeof drawn)[number]);
    expect((await interview.draw(sitting)).drawn).toEqual([]);
  });

  test('an answered question is out of the jar', async () => {
    const notes = bankOnly();
    notes[TODAY] = '---\nanswers:\n  - "[[Bank/craft#^b1]]"\n---\n\n## Asked\n\n';
    const { v, interview } = open(notes);
    const drawing = await interview.draw(v.file(TODAY));
    expect(drawing.drawn).toEqual([]);
    expect(drawing.jars.questions).toBe(0);
  });
});

// Who chose the paragraph decides everything about what is asked of it.
const PICK_UP = 'I want to get back to the rig and find out why the pelvis weighting went wrong.';

/**
 * Yesterday the owner answered the Bookmark, so `next` on `me` points at what
 * they wrote. `Bank/closing`'s only entry carries a Role, so the Bank jar is
 * empty and every row a draw finds here is the paragraph jar's.
 */
const bookmarked = (next = '[[Sittings/2026-09-14#^y1]]'): Record<string, string> => ({
  [TODAY]: EMPTY_SITTING,
  'me.md': `---\nnext: "${next}"\n---\n\nThe self.\n`,
  'Sittings/2026-09-14.md': [
    '---',
    'answers:',
    '  - "[[Bank/closing#^bm1]]"',
    '---',
    '',
    '## Asked',
    '',
    '> [!ask] where should we pick up?',
    '> from [[Bank/closing#^bm1]]',
    '',
    `${PICK_UP} ^y1`,
    '',
  ].join('\n'),
  'Bank/closing.md':
    '---\nkind: bank\n---\n\n- where should we pick up? #register/intention #role/bookmark ^bm1\n',
});

// ---------------------------------------------------------------------------

describe('the pick-up', () => {
  // `next` was written by the Bookmark and read by NOTHING until 2026-09-17.
  // The owner kept the Bookmark on this condition: "I can see how something
  // like what we should pick up on tomorrow might be useful if the model
  // actually ends up using it."
  test('what the owner said to pick up is the first row, and it says so', async () => {
    const { v, interview } = open(bookmarked());
    const { drawn } = await interview.draw(v.file(TODAY));
    expect(drawn[0]?.pickUp).toBe(true);
    expect(drawn[0]?.source.key).toBe('Sittings/2026-09-14.md#^y1');
    expect(drawn[0]?.source.text).toBe(PICK_UP);
  });

  test('it takes one of the rows, never an extra one', async () => {
    const notes = bookmarked();
    notes['Bank/craft.md'] =
      '---\nkind: bank\n---\n\n- one? #register/episode ^b1\n- two? #register/episode ^b2\n- three? #register/episode ^b3\n';
    const { v, interview } = open(notes);
    const { drawn } = await interview.draw(v.file(TODAY), 3);
    expect(drawn).toHaveLength(3);
    expect(drawn[0]?.pickUp).toBe(true);
    expect(drawn.slice(1).every((d) => d.pickUp === undefined)).toBe(true);
  });

  // It sits in the paragraph jar too, and a draw that offered it twice would
  // spend two of three rows on one paragraph.
  test('the jar cannot hand back the same paragraph', async () => {
    const { v, interview } = open(bookmarked());
    const { drawn, jars } = await interview.draw(v.file(TODAY), 3);
    expect(new Set(drawn.map((d) => d.source.key)).size).toBe(drawn.length);
    expect(drawn).toHaveLength(1);
    // And the counts are honest about it: the pick-up left the jar.
    expect(jars.paragraphs).toBe(0);
  });

  test('followed, it stops coming back: an answer linked to it is enough', async () => {
    const notes = bookmarked();
    notes['Sittings/2026-09-16.md'] =
      '---\nanswers:\n  - "[[Sittings/2026-09-14#^y1]]"\n---\n\n## Asked\n\nI re-weighted it. ^z1\n';
    const { v, interview } = open(notes);
    const { drawn } = await interview.draw(v.file(TODAY));
    expect(drawn.every((d) => d.pickUp === undefined)).toBe(true);
  });

  // The Bookmark answered THIS Sitting names an edge the owner has not walked
  // away from yet. The jar holds today's own blocks out for the same reason.
  test('a Bookmark answered today is not offered back the same day', async () => {
    const notes = bookmarked('[[Sittings/2026-09-15#^t1]]');
    notes[TODAY] = `---\n---\n\n## Asked\n\n${PICK_UP} ^t1\n`;
    const { v, interview } = open(notes);
    const { drawn } = await interview.draw(v.file(TODAY));
    expect(drawn.every((d) => d.pickUp === undefined)).toBe(true);
  });

  test('no Bookmark answered yet, no pick-up row', async () => {
    const notes = bookmarked();
    notes['me.md'] = '---\n---\n\nThe self.\n';
    const { v, interview } = open(notes);
    const { drawn } = await interview.draw(v.file(TODAY));
    expect(drawn.every((d) => d.pickUp === undefined)).toBe(true);
  });

  // A ref written into a property days ago outlives the text it named.
  test('a `next` whose block is gone offers nothing, and refuses nothing either', async () => {
    const { v, interview, surface } = open(bookmarked('[[Sittings/2026-09-14#^gone]]'));
    const { drawn } = await interview.draw(v.file(TODAY));
    expect(drawn.every((d) => d.pickUp === undefined)).toBe(true);
    expect(surface.notices).toHaveLength(0);
  });

  // `next` lands on the Target when the day has one (closing.ts#writeBookmark);
  // both ends ask the same question, so both find the same note.
  test('with a Target set, the pick-up is read off the Target', async () => {
    const notes = bookmarked();
    notes['me.md'] = '---\n---\n\nThe self.\n';
    notes['Pieces/rigging.md'] =
      '---\ntitle: Rigging\nstatus: published\ndate: 2021-03-04\nnext: "[[Sittings/2026-09-14#^y1]]"\n---\n\nA published line. ^p-001\n';
    notes[TODAY] = '---\nabout: "[[Pieces/rigging]]"\n---\n\n## Asked\n\n';
    const { v, interview } = open(notes);
    const { drawn } = await interview.draw(v.file(TODAY), 3);
    expect(drawn[0]?.pickUp).toBe(true);
    expect(drawn[0]?.source.key).toBe('Sittings/2026-09-14.md#^y1');
  });
});

// ---------------------------------------------------------------------------

describe('the seed — a Sitting is never born blank', () => {
  test('the seed uses the configured bank proportions before choosing a question', async () => {
    const { v, interview, host } = open({
      [TODAY]: EMPTY_SITTING,
      'Bank/ordinary-life.md': '---\nkind: bank\n---\n- what was lunch? #register/episode ^o1\n',
      'Bank/invention.md': '---\nkind: bank\n---\n- what might be next? #register/possibility ^i1\n- what could change? #register/possibility ^i2\n',
    });
    host.settings = { ...host.settings, bankWeights: { 'ordinary-life.md': 90, 'invention.md': 10 } };
    const random = spyOn(Math, 'random').mockImplementation(sequence([0.85, 0]));
    try {
      expect(await interview.seed(v.file(TODAY))).toBe(true);
      expect(asksIn(v, TODAY)[0]?.sourceRef).toBe('Bank/ordinary-life#^o1');
    } finally {
      random.mockRestore();
    }
  });

  test('disabled banks stay disabled for the seed and a manual draw can still use paragraphs', async () => {
    const { v, interview, host } = open({
      ...bankOnly(),
      'Pieces/rigging.md': `---\ntitle: Rigging\nstatus: published\n---\n\n${PARAGRAPH} ^p1\n`,
    });
    host.settings = { ...host.settings, bankWeights: { 'craft.md': 0 } };
    expect(await interview.seed(v.file(TODAY))).toBe(false);
    expect(v.text(TODAY)).toBe(EMPTY_SITTING);
    const drawing = await interview.draw(v.file(TODAY));
    expect(drawing.jars.questions).toBe(0);
    expect(drawing.drawn.map((d) => d.source.key)).toEqual(['Pieces/rigging.md#^p1']);
  });

  test('one Bank question, and no model call on the way', async () => {
    const { model, seen } = recordingModel({ followUps: ['never asked'] });
    const { v, interview } = open(bankOnly(), model);
    expect(await interview.seed(v.file(TODAY))).toBe(true);

    const asks = asksIn(v, TODAY);
    expect(asks).toHaveLength(1);
    expect(asks[0]?.question).toBe('what did you make?');
    expect(asks[0]?.sourceRef).toBe('Bank/craft#^b1');
    expect(seen.revisit).toHaveLength(0);
    expect(seen.invitation).toHaveLength(0);
    expect(seen.followUp).toHaveLength(0);
  });

  // The shape `Templates/Sitting.md` actually makes. A note-wide "does it
  // hold an Ask?" check reads the Closing move the template carried in and
  // never seeds anything — measured against the real template, 2026-09-17.
  test('a Sitting born from the template is seeded, Closing move and all', async () => {
    const { v, interview } = open({
      [TODAY]: '## Asked\n\n## Closing\n\n> [!ask] where should we pick up?\n> from [[Bank/closing#^x1]]\n',
      'Bank/craft.md': '---\nkind: bank\n---\n\n- what did you make? #register/episode ^b1\n',
      'Bank/closing.md':
        '---\nkind: bank\n---\n\n- where should we pick up? #register/intention #role/bookmark ^x1\n',
    });
    expect(await interview.seed(v.file(TODAY))).toBe(true);

    const asks = asksIn(v, TODAY);
    expect(asks.map((a) => a.question)).toEqual(['what did you make?', 'where should we pick up?']);
    // And the Closing move stays at the END: the seed lands above its heading.
    expect(v.text(TODAY).indexOf('what did you make?')).toBeLessThan(v.text(TODAY).indexOf('## Closing'));
  });

  test('a Sitting whose Asked section already holds one is left exactly as it was', async () => {
    const { v, interview } = open(bankOnly());
    const sitting = v.file(TODAY);
    expect(await interview.seed(sitting)).toBe(true);
    const seeded = v.text(TODAY);
    expect(await interview.seed(sitting)).toBe(false);
    expect(v.text(TODAY)).toBe(seeded);
  });

  test('an empty Bank writes nothing rather than an empty Ask', async () => {
    const { v, interview } = open({ [TODAY]: EMPTY_SITTING });
    expect(await interview.seed(v.file(TODAY))).toBe(false);
    expect(v.text(TODAY)).toBe(EMPTY_SITTING);
  });

  // A Bank entry with a Role is carried into the Sitting by the template.
  test('a Closing move is never the seed', async () => {
    const { v, interview } = open(bookmarked());
    expect(await interview.seed(v.file(TODAY))).toBe(false);
  });

  // A Target closes the Bank jar, and the seed will not reach for the model
  // to compose from a paragraph. The day stays as the owner set it.
  test('a Target closes the Bank, so nothing is seeded', async () => {
    const notes: Record<string, string> = bankOnly();
    notes[TODAY] = '---\nabout: "[[Pieces/rigging]]"\n---\n\n## Asked\n\n';
    notes['Pieces/rigging.md'] = '---\ntitle: Rigging\nstatus: published\n---\n\nA line. ^p-001\n';
    const { v, interview } = open(notes);
    expect(await interview.seed(v.file(TODAY))).toBe(false);
  });

  test('a due on the entry carries into the seeded Ask', async () => {
    const { v, interview } = open({
      [TODAY]: EMPTY_SITTING,
      'Bank/craft.md': '---\nkind: bank\n---\n\n- state your model so far #register/knowledge due: 2026-12-01 ^b1\n',
    });
    expect(await interview.seed(v.file(TODAY))).toBe(true);
    expect(asksIn(v, TODAY)[0]?.due).toBe('2026-12-01');
  });

  test('a Sitting with no `## Asked` heading gets one', async () => {
    const { v, interview } = open({
      'Sittings/2026-09-15.md': '',
      'Bank/craft.md': '---\nkind: bank\n---\n\n- what did you make? #register/episode ^b1\n',
    });
    expect(await interview.seed(v.file(TODAY))).toBe(true);
    expect(v.text(TODAY)).toContain('## Asked');
    expect(asksIn(v, TODAY)).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------

describe('the Invitation — the draw found it', () => {
  // The fixture still holds `Lenses/invitation.md`. It is not read: the Lens
  // is a setting, so every install has one.
  test('the paragraph seeds the question, with NO framing and the invitation Lens', async () => {
    const { model, seen } = recordingModel();
    const { v, interview } = open(paragraphOnly(), model);
    const paragraph = await drawnParagraph(interview, v.file(TODAY));
    await interview.offerFrom(paragraph, 'picked');

    expect(seen.invitation).toHaveLength(1);
    expect(seen.revisit).toHaveLength(0);
    expect(seen.invitation[0]?.paragraph).toBe(PARAGRAPH);
    expect(seen.invitation[0]?.lens).toBe(INVITATION_LENS);
  });

  test('the owner’s own invitation Lens replaces the shipped one', async () => {
    const { model, seen } = recordingModel();
    const { v, interview, host } = open(paragraphOnly(), model);
    host.settings.invitationLens = 'Ask about the people, not the place.';
    await interview.offerFrom(await drawnParagraph(interview, v.file(TODAY)), 'picked');
    expect(seen.invitation[0]?.lens).toBe('Ask about the people, not the place.');
  });

  // The framing is what stops a Revisit reading as random. It is what would
  // make an Invitation read as a question about 2021.
  test('the framing is not sent at all: there is nowhere to put it', async () => {
    const { model, seen } = recordingModel();
    const { v, interview } = open(paragraphOnly(), model);
    await interview.offerFrom(await drawnParagraph(interview, v.file(TODAY)), 'picked');
    expect(Object.keys(seen.invitation[0] ?? {})).not.toContain('framing');
  });

  test('a Sitting block still carries the question it answered into the Asked set', async () => {
    const { model, seen } = recordingModel();
    const { v, interview } = open(sittingBlock(), model);
    await interview.offerFrom(await drawnParagraph(interview, v.file(TODAY)), 'picked');
    // Without this the draw could hand back the question that made the block.
    expect(seen.invitation[0]?.asked).toEqual(['what broke in the rig?']);
  });

  // It was cited and NOT shown until 2026-09-29, on the reasoning that 2020
  // prose under a question about now undoes the work. In use the owner could
  // not see what was being asked about; the words are pasted now, as on the
  // pointed path.
  test('accepting cites the paragraph and pastes it', async () => {
    const { model } = recordingModel({ invitation: [{ question: 'what do you keep repairing?' }] });
    const { v, interview } = open(paragraphOnly(), model);
    const sitting = v.file(TODAY);
    const paragraph = await drawnParagraph(interview, sitting);
    await interview.acceptFrom(sitting, paragraph, { question: 'what do you keep repairing?' });

    const written = v.text(TODAY);
    expect(written).toContain('> [!ask] what do you keep repairing?');
    expect(written).toContain('> from [[Pieces/rigging#^p-001]]');
    expect(written).toContain(`> > ${PARAGRAPH}\n`);
    expect(written).not.toContain('![[');
  });

  // A virtual id previews nothing on hover and lands at the top of the note on
  // a click, so without the words the owner cannot see what was asked about.
  // Found in the Notion export on 2026-09-29: two Asks, and nothing to read.
  test('a drawn paragraph with no id is pasted, since its link cannot show it', async () => {
    const { model } = recordingModel({ invitation: [{ question: 'what do you keep repairing?' }] });
    const { v, interview } = open({ [TODAY]: EMPTY_SITTING, 'Pieces/rigging.md': `---\n---\n\n${PARAGRAPH}\n` }, model);
    const sitting = v.file(TODAY);
    const paragraph = await drawnParagraph(interview, sitting);
    await interview.acceptFrom(sitting, paragraph, { question: 'what do you keep repairing?' });

    const written = v.text(TODAY);
    expect(written).toContain(`> from [[Pieces/rigging#^${virtualId(PARAGRAPH)}]]`);
    expect(written).toContain(`> > ${PARAGRAPH}`);
  });
});

describe('the Revisit — the owner pointed at it', () => {
  test('the paragraph is interviewed, with its framing and the craft Lens', async () => {
    const { model, seen } = recordingModel();
    const { v, interview } = open(paragraphOnly(), model);
    const paragraph = await drawnParagraph(interview, v.file(TODAY));
    await interview.offerFrom(paragraph, 'pointed');

    expect(seen.revisit).toHaveLength(1);
    expect(seen.invitation).toHaveLength(0);
    expect(seen.revisit[0]?.framing).toBe('in 2021, in "Rigging"');
    expect(seen.revisit[0]?.lens).toBe(CRAFT_LENS);
  });

  test('the owner’s own craft Lens replaces the shipped one', async () => {
    const { model, seen } = recordingModel();
    const { v, interview, host } = open(paragraphOnly(), model);
    host.settings.craftLens = 'Ask what the tool did that they did not expect.';
    await interview.offerFrom(await drawnParagraph(interview, v.file(TODAY)), 'pointed');
    expect(seen.revisit[0]?.lens).toBe('Ask what the tool did that they did not expect.');
  });

  test('the owner’s Stance reaches the Revisit; the shipped one when theirs is empty', async () => {
    const { model, seen } = recordingModel();
    const { v, interview, host } = open(paragraphOnly(), model);
    await interview.offerFrom(await drawnParagraph(interview, v.file(TODAY)), 'pointed');
    host.settings.stance = 'You are a patient oral historian.';
    await interview.offerFrom(await drawnParagraph(interview, v.file(TODAY)), 'pointed');
    expect(seen.revisit.map((r) => r.stance)).toEqual([STANCE, 'You are a patient oral historian.']);
  });

  test('a paragraph from a Piece has no Asked set, and says so by being empty', async () => {
    const { model, seen } = recordingModel();
    const { v, interview } = open(paragraphOnly(), model);
    await interview.offerFrom(await drawnParagraph(interview, v.file(TODAY)), 'pointed');
    expect(seen.revisit[0]?.asked).toEqual([]);
  });

  // Pasted, not embedded, since 2026-09-29: an Ask reads the same whether its
  // source carries a real id or a virtual one, and outside Obsidian too.
  test('accepting pastes the paragraph under the Ask, so it reads in place', async () => {
    const { model } = recordingModel({ revisit: [{ question: 'which corner broke it first?' }] });
    const { v, interview } = open(paragraphOnly(), model);
    const sitting = v.file(TODAY);
    const paragraph = await drawnParagraph(interview, sitting);
    await interview.acceptFrom(sitting, paragraph, { question: 'which corner broke it first?' });

    const written = v.text(TODAY);
    expect(written).toContain('> from [[Pieces/rigging#^p-001]]');
    expect(written).toContain(`> > ${PARAGRAPH}\n`);
    expect(written).not.toContain('![[');
  });

  // A paragraph without an id is cited by its virtual id and PASTED under the
  // Ask: an embed of an id the note does not carry would render broken. Until
  // 2026-09-29 it was given a real id, written into the owner's prose.
  test('a paragraph with no id is cited by its virtual id and pasted, never written', async () => {
    const note = `---\n---\n\n${PARAGRAPH}\n`;
    const { v, interview } = open({ [TODAY]: EMPTY_SITTING, 'Anywhere/notebook.md': note });
    const sitting = v.file(TODAY);
    const picked = interview.selection({
      file: v.file('Anywhere/notebook.md'),
      selected: 'the hips always break',
      line: 3,
    }) as Paragraph;
    await interview.acceptFrom(sitting, picked, { question: 'which corner broke it first?' });

    expect(v.text('Anywhere/notebook.md')).toBe(note);
    const written = v.text(TODAY);
    expect(written).toContain(`> from [[Anywhere/notebook#^${virtualId(PARAGRAPH)}]]`);
    expect(written).toContain(`> > ${PARAGRAPH}`);
    expect(written).not.toContain('![[');
    expect(asksIn(v, TODAY).at(-1)?.sourceRef).toBe(`Anywhere/notebook#^${virtualId(PARAGRAPH)}`);
  });
});

describe('either way', () => {
  test('with the model off the offer is empty, so the caller shows the one fixed fallback', async () => {
    const { v, interview } = open(paragraphOnly());
    expect((await interview.offerFrom(await drawnParagraph(interview, v.file(TODAY)), 'picked')).candidates).toEqual([]);
    expect((await interview.offerFrom(await drawnParagraph(interview, v.file(TODAY)), 'pointed')).candidates).toEqual([]);
  });

  // Nothing asks for a due marker today. A Lens is prose the owner edits, so
  // any Lens can start; the mechanism stays.
  test('a due marker on the candidate becomes a due line on the Ask', async () => {
    const { v, interview } = open(paragraphOnly());
    const sitting = v.file(TODAY);
    const paragraph = await drawnParagraph(interview, sitting);
    await interview.acceptFrom(sitting, paragraph, { question: 'can you rig one by Friday?', dueDays: 7 });
    expect(v.text(TODAY)).toMatch(/> due: \d{4}-\d{2}-\d{2}/);
  });
});

describe('answering', () => {
  const answered = () => ({
    [TODAY]: [
      '---',
      '---',
      '',
      '## Asked',
      '',
      '> [!ask] what broke in the rig?',
      '> from [[Bank/craft#^b1]]',
      '',
      ANSWERED,
      '',
      '> [!ask] what else did you try?',
      '> from [[Bank/craft#^b2]]',
      '',
    ].join('\n'),
    'Bank/craft.md':
      '---\nkind: bank\n---\n\n- what broke in the rig? #register/episode ^b1\n- what else did you try? #register/episode ^b2\n',
    'Pieces/cities.md': `---\ntitle: Cities\nstatus: published\n---\n\nThe pelvis bone was weighted wrong in every rig I made that year. ^p-004\n`,
  });

  test('the Follow-up is composed with the owner’s Lens and Stance, or the shipped ones', async () => {
    const { model, seen } = recordingModel({ followUps: ['which bone did you weight it to?'] });
    const shipped = open(answered(), model);
    await markAt(shipped.interview, { file: shipped.v.file(TODAY), line: 8, document: shipped.v.text(TODAY) });
    const own = open(answered(), model);
    own.host.settings.followUpLens = 'Ask for the next thing they did.';
    own.host.settings.stance = 'You are a patient oral historian.';
    await markAt(own.interview, { file: own.v.file(TODAY), line: 8, document: own.v.text(TODAY) });
    expect(seen.followUp.map((f) => [f.lens, f.stance])).toEqual([
      [FOLLOW_UP_LENS, STANCE],
      ['Ask for the next thing they did.', 'You are a patient oral historian.'],
    ]);
  });

  test('marking links the answer at birth, then asks bonsai what follows', async () => {
    const { model, seen } = recordingModel({ followUps: ['which bone did you weight it to?'] });
    const { v, interview, surface } = open(answered(), model);
    const marked = await markAt(interview, { file: v.file(TODAY), line: 8, document: v.text(TODAY) });

    expect(surface.notices).toContain('Answer kept, and linked to its question.');
    expect(v.frontmatter(TODAY)['answers']).toEqual(['[[Bank/craft#^b1]]']);

    // The Follow-up is measured against every other question this Sitting put.
    expect(seen.followUp[0]?.question).toBe('what broke in the rig?');
    expect(seen.followUp[0]?.answer).toBe(ANSWERED);
    expect(seen.followUp[0]?.asked).toEqual(['what else did you try?']);
    expect(seen.followUp[0]?.target).toBe('me');
    // A root: nothing came before it.
    expect(seen.followUp[0]?.earlier).toEqual([]);

    expect(marked?.questions).toEqual(['which bone did you weight it to?']);
  });

  test('marking a Follow-up’s answer hands bonsai the questions and answers that led to it', async () => {
    const { model, seen } = recordingModel({ followUps: ['which bone?'] });
    const { v, interview } = open({
      [TODAY]: [
        '---',
        '---',
        '',
        '## Asked',
        '',
        '> [!ask] what broke in the rig?',
        '> from [[Bank/craft#^b1]]',
        '',
        `${ANSWERED} ^a1`,
        '',
        '> [!ask] which bone did you weight it to?',
        '> from [[Sittings/2026-09-15#^a1]]',
        '',
        'The spine, and it pulled the legs sideways.',
        '',
      ].join('\n'),
      'Bank/craft.md': '---\nkind: bank\n---\n\n- what broke in the rig? #register/episode ^b1\n',
    }, model);
    await markAt(interview, { file: v.file(TODAY), line: 13, document: v.text(TODAY) });

    expect(seen.followUp[0]?.question).toBe('which bone did you weight it to?');
    expect(seen.followUp[0]?.earlier).toEqual([{ question: 'what broke in the rig?', answer: ANSWERED }]);
  });

  test('accepting a Follow-up writes it as an Ask citing the answer block', async () => {
    const { model } = recordingModel({ followUps: ['which bone did you weight it to?'] });
    const { v, interview } = open(answered(), model);
    const sitting = v.file(TODAY);
    const marked = await markAt(interview, { file: sitting, line: 8, document: v.text(TODAY) });
    await interview.acceptFollowUp(marked?.answer as KeptAnswer, marked?.questions[0] as string);

    const id = /\^([a-z0-9]{6})/.exec(v.text(TODAY))?.[1];
    expect(v.text(TODAY)).toContain('> [!ask] which bone did you weight it to?');
    expect(v.text(TODAY)).toContain(`> from [[Sittings/2026-09-15#^${id}]]`);
  });

  test('with the model off, marking still links the answer and asks nothing', async () => {
    const { v, interview } = open(answered());
    const marked = await markAt(interview, { file: v.file(TODAY), line: 8, document: v.text(TODAY) });
    expect(v.frontmatter(TODAY)['answers']).toEqual(['[[Bank/craft#^b1]]']);
    expect(marked?.questions).toEqual([]);
  });

  // The Closing move itself is closing.ts's, and test/closing.test.ts holds it
  // at that interface. This is the CHAINING: marking runs it. It lived inside
  // markAnswered until 2026-09-17, where a callout parser had to know what a
  // Bank Role was.
  test('marking a Bookmark answer leaves a place in the Sitting', async () => {
    const { v, interview } = open({
      [TODAY]: [
        '---',
        'about: "[[Blender]]"',
        '---',
        '',
        '## Asked',
        '',
        '> [!ask] where should we pick up?',
        '> from [[Bank/closing#^bm1]]',
        '',
        'With the hips. That is where it broke.',
        '',
      ].join('\n'),
      'Domains/Blender.md': '---\ngathers: [blender]\n---\n\nI rig badly.\n',
      'Bank/closing.md':
        '---\nkind: bank\n---\n\n- where should we pick up? #register/intention #role/bookmark ^bm1\n',
    });
    await markAt(interview, { file: v.file(TODAY), line: 9, document: v.text(TODAY) });
    expect((v.frontmatter(TODAY)['return-to'] as string[])[0]).toMatch(/^\[\[Sittings\/2026-09-15#\^[a-z0-9]{6}\|With the hips\./);
  });

  // The command's half: the note and the line, read where the editor still
  // holds them. This lived in main.ts until 2026-09-16 and no test could reach
  // any of it.
  describe('every way marking refuses', () => {
    test('a note that is not a Sitting refuses, and writes nothing', async () => {
      const { v, interview, surface } = open(answered());
      expect(await markAt(interview, { file: v.file('Pieces/cities.md'), line: 5, document: v.text('Pieces/cities.md') })).toBeNull();
      expect(surface.notices).toEqual(['Open the daily note that holds the answer first.']);
      expect(v.writes).toHaveLength(0);
    });

    test('a line under no Ask refuses, and writes nothing', async () => {
      const { v, interview, surface } = open(answered());
      expect(await markAt(interview, { file: v.file(TODAY), line: 3, document: v.text(TODAY) })).toBeNull();
      expect(surface.notices).toEqual(['Put the cursor in an answer, or on its question, then try again.']);
      expect(v.writes).toHaveLength(0);
    });

    // NOT a refusal. Running it again on a linked answer is how the owner asks
    // for another Follow-up: the chooser does not persist, so without this the
    // questions were reachable exactly once, in the seconds after marking.
    test('an answer already linked is marked again, writes nothing, and composes afresh', async () => {
      const { model, seen } = recordingModel({ followUps: ['which bone did you weight it to?'] });
      const { v, interview, surface } = open(answered(), model);
      await markAt(interview, { file: v.file(TODAY), line: 8, document: v.text(TODAY) });
      const before = v.text(TODAY);
      // The frontmatter write moved every body line down; find the answer again.
      const moved = (parseAsks(v.text(TODAY))[0] as Ask).firstParagraph?.start as number;

      const again = await markAt(interview, { file: v.file(TODAY), line: moved, document: v.text(TODAY) });

      expect(again?.questions).toEqual(['which bone did you weight it to?']);
      expect(seen.followUp).toHaveLength(2);
      // Nothing CHANGES the second time: the block keeps the id it has and
      // `answers` keeps the one entry. (`processFrontMatter` is still called,
      // and still re-serialises; it just has nothing to add.)
      expect(v.text(TODAY)).toBe(before);
      expect(v.frontmatter(TODAY)['answers']).toEqual(['[[Bank/craft#^b1]]']);
      // And it is not announced twice.
      expect(surface.notices).toEqual(['Answer kept, and linked to its question.']);
    });

    // The chooser's "Different questions": the offer lives in the modal, and
    // the modal hands it back. Nothing is marked again and nothing is written;
    // what was offered joins the asked set, so none of it can come back.
    test('asking for different Follow-ups measures them against what was offered', async () => {
      const { model, seen } = recordingModel({ followUps: ['what did the hips do?'] });
      const { v, interview } = open(answered(), model);
      const marked = await markAt(interview, { file: v.file(TODAY), line: 8, document: v.text(TODAY) });
      const before = v.text(TODAY);

      const more = await interview.followUps(marked?.answer as KeptAnswer, ['which bone?']);

      expect(more.questions).toEqual(['what did the hips do?']);
      // Found by its question after the frontmatter write moved it.
      expect(seen.followUp[1]?.answer).toBe(ANSWERED);
      expect(seen.followUp[1]?.asked).toEqual(['what else did you try?', 'which bone?']);
      expect(v.text(TODAY)).toBe(before);
    });

    // markAnswered hands back the reason; this is the Surface saying it.
    test('an Ask with nothing written under it refuses in the owner’s words', async () => {
      const { v, interview, surface } = open(answered());
      expect(await markAt(interview, { file: v.file(TODAY), line: 12, document: v.text(TODAY) })).toBeNull();
      expect(surface.notices).toEqual(['Nothing is written under this question yet. It stays open.']);
      expect(v.writes).toHaveLength(0);
    });
  });
});

// Finish for now: the answer is kept and the sitting can end there. The model
// is on in nearly every test here, because "no question after it" is only a
// promise when a question could have been asked.
describe('finishing', () => {
  const Q1 = ['> [!ask] what is in the top drawer?', '> from [[Bank/lab#^b1]]', ''];
  const Q2 = ['> [!ask] what did you drink today?', '> from [[Bank/lab#^b2]]', ''];
  const KEPT = 'Answer kept, and linked to its question.';
  const day = (...body: string[]) => ({
    [TODAY]: ['---', 'mood: calm', '---', '', '## Asked', '', ...body, ''].join('\n'),
    'Bank/lab.md': '---\nkind: bank\n---\n\n- what is in the top drawer? ^b1\n- what did you drink today? ^b2\n- where should we pick up? #role/bookmark ^bm1\n',
    'me.md': '---\ntitle: me\n---\n\nThe self.\n',
  });
  const lineOf = (v: ReturnType<typeof fakeVault>, words: string) => v.text(TODAY).split('\n').findIndex((l) => l.startsWith(words));
  const at = (v: ReturnType<typeof fakeVault>, words: string) => ({ file: v.file(TODAY), line: lineOf(v, words), document: v.text(TODAY) });

  test('keeps the answer, says so once, and never calls the model that is on', async () => {
    const { model, seen } = recordingModel({ followUps: ['which key?'] });
    const { v, interview, surface } = open(day(...Q1, 'A brass key.'), model);
    expect(await interview.finish(at(v, 'A brass key.'))).toBe(true);
    expect(v.frontmatter(TODAY)['answers']).toEqual(['[[Bank/lab#^b1]]']);
    expect(v.text(TODAY)).toMatch(/^A brass key\. \^[a-z0-9]{6}$/m);
    expect(surface.notices).toEqual([KEPT]);
    expect(seen.followUp).toHaveLength(0);
  });

  test('the words are the owner’s: only an id and a property are added', async () => {
    const { v, interview } = open(day(...Q1, 'A brass key.', '', 'And dust.'));
    const before = v.text(TODAY);
    await interview.finish(at(v, 'And dust.'));
    const after = v.text(TODAY).replace(/ \^[a-z0-9]{6}$/m, '').replace(/^answers:\n {2}- .*\n/m, '');
    expect(after).toBe(before);
  });

  test('an answer kept already is left as it is, and said to be kept', async () => {
    const { model, seen } = recordingModel({ followUps: ['which key?'] });
    const { v, interview, surface } = open(day(...Q1, 'A brass key.'), model);
    await interview.finish(at(v, 'A brass key.'));
    v.writes.length = 0;
    surface.notices.length = 0;
    expect(await interview.finish(at(v, 'A brass key.'))).toBe(true);
    expect(v.writes).toHaveLength(0);
    expect(surface.notices).toEqual(['This answer is already kept.']);
    expect(seen.followUp).toHaveLength(0);
  });

  test('a follow-up can still be asked for after finishing', async () => {
    const { model } = recordingModel({ followUps: ['which key?'] });
    const { v, interview } = open(day(...Q1, 'A brass key.'), model);
    await interview.finish(at(v, 'A brass key.'));
    expect((await markAt(interview, at(v, 'A brass key.')))?.questions).toEqual(['which key?']);
  });

  test('the closing question still leaves its place, with no model call', async () => {
    const { model, seen } = recordingModel({ followUps: ['which key?'] });
    const { v, interview } = open(day('## Closing', '', '> [!ask] where should we pick up?', '> from [[Bank/lab#^bm1]]', '', 'The shed.'), model);
    await interview.finish(at(v, 'The shed.'));
    expect((v.frontmatter(TODAY)['return-to'] as string[])[0]).toMatch(/^\[\[Sittings\/2026-09-15#\^[a-z0-9]{6}\|The shed\./);
    expect(seen.followUp).toHaveLength(0);
  });

  // Obsidian saves about two seconds after the last keystroke. Someone who
  // writes one line and finishes is inside those two seconds.
  test('what was typed a moment ago is part of the answer', async () => {
    const { v, interview, surface } = open(day(...Q1, ''));
    const document = `${v.text(TODAY).trimEnd()}\n\nA brass key.\n`;
    surface.unsaved = () => v.app.vault.process(v.file(TODAY), () => document);
    expect(await interview.finish({ file: v.file(TODAY), line: 10, document })).toBe(true);
    expect(v.text(TODAY)).toMatch(/^A brass key\. \^/m);
  });

  test('a short answer is kept though its words are elsewhere in the note', async () => {
    const { v, interview, surface } = open(day(...Q1, 'Tea tins.', '', ...Q2, 'Tea'));
    await interview.finish({ file: v.file(TODAY), line: v.text(TODAY).split('\n').indexOf('Tea'), document: v.text(TODAY) });
    expect(surface.notices).toEqual([KEPT]);
    expect(v.text(TODAY)).toMatch(/^Tea \^[a-z0-9]{6}$/m);
    expect(v.text(TODAY)).toMatch(/^Tea tins\.$/m);
  });

  test('the same question asked twice: each answer is kept on its own', async () => {
    const { v, interview, surface } = open(day(...Q1, 'Tea', '', ...Q1, 'Tea'));
    await interview.finish({ file: v.file(TODAY), line: v.text(TODAY).split('\n').lastIndexOf('Tea'), document: v.text(TODAY) });
    expect(v.text(TODAY)).toMatch(/^Tea$[\s\S]*^Tea \^[a-z0-9]{6}$/m);
    await interview.finish({ file: v.file(TODAY), line: v.text(TODAY).split('\n').indexOf('Tea'), document: v.text(TODAY) });
    expect(surface.notices).toEqual([KEPT, KEPT]);
    expect(v.text(TODAY).match(/^Tea \^/gm)).toHaveLength(2);
  });

  test('with the cursor on the question, its answer is kept', async () => {
    const { v, interview } = open(day(...Q1, 'A brass key.'));
    expect(await interview.finish(at(v, '> [!ask]'))).toBe(true);
    expect(v.text(TODAY)).toMatch(/^A brass key\. \^/m);
  });

  test('nothing written: the question stays open and nothing is written', async () => {
    const { v, interview, surface } = open(day(...Q1, ''));
    expect(await interview.finish(at(v, '> [!ask]'))).toBe(false);
    expect(surface.notices).toEqual(['Nothing is written under this question yet. It stays open.']);
    expect(v.writes).toHaveLength(0);
  });

  test('an answer that opens with a quote says why it cannot be linked', async () => {
    const { v, interview, surface } = open(day(...Q1, '```', 'code', '```'));
    expect(await interview.finish(at(v, 'code'))).toBe(false);
    expect(surface.notices).toEqual(['This answer opens with a quote, a table, code or another block that cannot carry the link. Put a line of words first.']);
    expect(v.writes).toHaveLength(0);
  });

  // A sync writes above the answer between the press and the mark. The line
  // number then names the answer above.
  test('lines that arrive above while finishing do not move the mark to another answer', async () => {
    const { v, interview, surface } = open(day(...Q2, 'Mother.', '', ...Q1, 'The lamp'));
    const press = at(v, 'The lamp');
    surface.unsaved = () => v.app.vault.process(v.file(TODAY), (t) => t.replace('## Asked', 'a\nb\nc\nd\n\n## Asked'));
    expect(await interview.finish(press)).toBe(true);
    expect(v.text(TODAY)).toMatch(/^The lamp \^[a-z0-9]{6}$/m);
    expect(v.text(TODAY)).toMatch(/^Mother\.$/m);
    expect(v.frontmatter(TODAY)['answers']).toEqual(['[[Bank/lab#^b1]]']);
  });

  test('a mark that an outside write undid is made again before it is called kept', async () => {
    const { v, interview, surface } = open(day(...Q1, 'The lamp'));
    const press = at(v, 'The lamp');
    const before = v.text(TODAY);
    const write = v.app.fileManager.processFrontMatter.bind(v.app.fileManager);
    let undone = 0;
    v.app.fileManager.processFrontMatter = async (f, fn) => {
      await write(f, fn);
      if (undone++ === 0) await v.app.vault.process(v.file(TODAY), () => before);
    };
    expect(await interview.finish(press)).toBe(true);
    expect(surface.notices).toEqual([KEPT]);
    expect(v.text(TODAY)).toMatch(/^The lamp \^[a-z0-9]{6}$/m);
    expect(v.frontmatter(TODAY)['answers']).toEqual(['[[Bank/lab#^b1]]']);
  });

  test('words that an outside write removed are not called unwritten', async () => {
    const { v, interview, surface } = open(day(...Q1, 'The lamp'));
    const press = at(v, 'The lamp');
    surface.unsaved = () => v.app.vault.process(v.file(TODAY), (t) => t.replace('The lamp', ''));
    expect(await interview.finish(press)).toBe(false);
    expect(surface.notices).toEqual(['The note changed at that moment, so the answer is not kept. Try again.']);
  });

  test('an answer that cannot be told from its twin any more is refused, and nothing is written', async () => {
    const { v, interview, surface } = open(day(...Q1, 'Tea', '', ...Q1, 'Tins'));
    const press = at(v, 'Tins');
    surface.unsaved = () => v.app.vault.process(v.file(TODAY), (t) => t.replace('Tins', 'Boxes'));
    v.writes.length = 0;
    expect(await interview.finish(press)).toBe(false);
    expect(surface.notices).toEqual(['The note changed at that moment, so the answer is not kept. Try again.']);
    expect(v.writes).toHaveLength(1);
  });

  test('an id of the owner’s own further down a list does not make the answer kept', async () => {
    const { v, interview, surface } = open(day(...Q1, 'Chair', '', ...Q1, '- a', '- b ^mine'));
    await interview.finish(at(v, 'Chair'));
    surface.notices.length = 0;
    await interview.finish(at(v, '- b'));
    expect(surface.notices).toEqual([KEPT]);
    expect(v.text(TODAY)).toMatch(/^- a \^[a-z0-9]{6}\n- b \^mine$/m);
  });

  test('of one question asked twice, a follow-up reads the answer it was asked about', async () => {
    const { model, seen } = recordingModel({ followUps: ['which?'] });
    const { v, interview } = open(day(...Q1, 'Chair', '', ...Q1, 'Lamp'), model);
    await markAt(interview, at(v, 'Lamp'));
    await markAt(interview, at(v, 'Chair'));
    expect(seen.followUp.map((f) => f.answer)).toEqual(['Lamp', 'Chair']);
  });

  test('a follow-up stopped while the answer is being kept keeps it and never calls the model', async () => {
    const { model, seen } = recordingModel({ followUps: ['which key?'] });
    const { v, interview, surface } = open(day(...Q1, 'A brass key.'), model);
    const stop = new AbortController();
    const answer = await interview.mark(at(v, 'A brass key.'));
    stop.abort();
    expect((await interview.followUps(answer as KeptAnswer, [], stop.signal)).questions).toEqual([]);
    expect(surface.notices).toEqual([KEPT]);
    expect(seen.followUp).toHaveLength(0);
  });

  test('a heading that hides the answer is given as the reason', async () => {
    const reason = async (words: string, ...body: string[]) => {
      const { v, interview, surface } = open(day(...body));
      expect(await interview.finish(at(v, words))).toBe(false);
      return surface.notices;
    };
    const starts = ['This answer starts with a heading, and a heading ends an answer. Put a line of words above it, then try again.'];
    expect(await reason('### Chairs', ...Q1, '### Chairs', '', 'A red one.')).toEqual(starts);
    expect(await reason('A red one.', ...Q1, '### Chairs', '', 'A red one.')).toEqual(starts);
    expect(await reason('> [!ask]', ...Q1, '### Chairs', '', 'A red one.')).toEqual(starts);
    expect(await reason('A red one.', ...Q1, 'Some.', '', '### Chairs', '', 'A red one.')).toEqual(['A heading ends the answer, and the cursor is below one. Put the cursor above the heading, then try again.']);
    expect(await reason('Later.', ...Q1, '## Notes', '', 'Later.')).toEqual(['Put the cursor in an answer, or on its question, then try again.']);
  });

  test('whether an answer is kept is read from the text in the editor', async () => {
    const { v, interview } = open(day(...Q1, 'A brass key.', '', ...Q2, 'Tea'));
    await interview.finish(at(v, 'A brass key.'));
    const kept = (words: string) => interview.keptAt(at(v, words));
    expect([kept('A brass key.'), kept('Tea'), kept('## Asked')]).toEqual([true, false, false]);
  });
});

describe('asking about a selection', () => {
  const reading = () => ({
    [TODAY]: EMPTY_SITTING,
    'Pieces/cities.md': `---\ntitle: Cities\nstatus: published\ndate: 2021-03-04\n---\n\n${PARAGRAPH} ^p-004\n`,
  });

  test('words with no prose in them are refused, and the reason is said once', async () => {
    const { v, interview, surface } = open(reading());
    expect(interview.selection({ file: v.file('Pieces/cities.md'), selected: '![a map](map.png)', line: 6 })).toBeNull();
    expect(surface.notices).toEqual(['That selection is a link, an image or markup. Select words to ask about.']);
    expect(v.writes).toHaveLength(0);
  });

  test('a selection becomes the source, framed by the note it sits in', async () => {
    const { model, seen } = recordingModel();
    const { v, interview } = open(reading(), model);
    const picked = interview.selection({
      file: v.file('Pieces/cities.md'),
      selected: 'the hips always break',
      line: 6,
    });
    await interview.offerFrom(picked as Paragraph, 'pointed');
    expect(seen.revisit[0]?.paragraph).toBe('the hips always break');
    expect(seen.revisit[0]?.framing).toBe('in 2021, in "Cities"');
  });

  test("the jar's word floor does not apply: what the owner points at, they meant", async () => {
    const { model, seen } = recordingModel();
    const { v, interview } = open(reading(), model);
    const picked = interview.selection({ file: v.file('Pieces/cities.md'), selected: 'the hips', line: 6 });
    await interview.offerFrom(picked as Paragraph, 'pointed');
    expect(seen.revisit[0]?.paragraph).toBe('the hips');
  });

  // Padding is the whole of it, and the whole of what moment did here. A
  // one-digit month or day would name a Sitting the vault sorts wrong and the
  // draw would never find twice.
  test('a day is named zero-padded, in local time', () => {
    expect(dayStamp(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(dayStamp(new Date(2026, 11, 31))).toBe('2026-12-31');
    expect(dayStamp(new Date(2026, 8, 17, 23, 59))).toBe('2026-09-17');
  });

  // The date came from a mocked `moment()` until 2026-09-17. The Sitting is
  // named from the real clock now, so the fixture is too: the test says which
  // day it is exactly once, and it is the same day the code will pick.
  test('a selection read outside a Sitting lands its Ask in today’s Sitting', async () => {
    const today = dayStamp(new Date());
    const { v, interview, surface } = open({
      [`Sittings/${today}.md`]: EMPTY_SITTING,
      'Pieces/cities.md': reading()['Pieces/cities.md'] as string,
    });
    const piece = v.file('Pieces/cities.md');
    const picked = interview.selection({ file: piece, selected: 'the hips always break', line: 6 });
    // The owner is reading the Piece, so the cursor cannot land in the Sitting.
    const sitting = await interview.sitting(piece);
    surface.landing = false;
    await interview.acceptFrom(sitting, picked as Paragraph, { question: 'which corner broke it first?' });

    expect(v.text(`Sittings/${today}.md`)).toContain('> [!ask] which corner broke it first?');
    expect(surface.notices).toContain(`Asked in ${today}.`);
  });
});

// A failed call and a declining model are not the same thing.
//
// Both composed nothing, and both were the value `[]` until 2026-09-18, so
// every caller above the seam said "the model had nothing to ask" whatever had
// happened — including a 404 naming a model id the server does not have, whose
// own explanation was sitting in the console log unread. The Interview carries
// the reason now; main.ts turns it into the Notice.
describe('why nothing was composed', () => {
  const FAILURE = `HTTP 404: {"error":{"message":"model 'nope' not found"}}`;
  const sitting = () => ({
    [TODAY]: [
      '---',
      '---',
      '',
      '## Asked',
      '',
      '> [!ask] what broke in the rig?',
      '> from [[Bank/craft#^b1]]',
      '',
      ANSWERED,
      '',
    ].join('\n'),
    'Bank/craft.md': '---\nkind: bank\n---\n\n- what broke in the rig? #register/episode ^b1\n',
    'Pieces/cities.md': `---\ntitle: Cities\nstatus: published\n---\n\n${PARAGRAPH} ^p-004\n`,
  });

  const pick = (interview: Interview, v: ReturnType<typeof open>['v']) =>
    interview.selection({ file: v.file('Pieces/cities.md'), selected: PARAGRAPH, line: 5 }) as Paragraph;

  test('a failed call carries its reason out of offerFrom', async () => {
    const { model } = recordingModel({ error: FAILURE });
    const { v, interview } = open(sitting(), model);
    const offer = await interview.offerFrom(pick(interview, v), 'pointed');
    expect(offer.candidates).toEqual([]);
    expect(offer.error).toBe(FAILURE);
  });

  // The distinction the type exists for. Nothing composed, nothing wrong.
  test('a declining model reports no error', async () => {
    const { model } = recordingModel();
    const { v, interview } = open(sitting(), model);
    const offer = await interview.offerFrom(pick(interview, v), 'pointed');
    expect(offer.candidates).toEqual([]);
    expect(offer.error).toBeNull();
  });

  test('a call that composed something is not a failure, whatever went wrong on the way', async () => {
    const { model } = recordingModel({ error: FAILURE, revisit: [{ question: 'which corner broke it first?' }] });
    const { v, interview } = open(sitting(), model);
    const offer = await interview.offerFrom(pick(interview, v), 'pointed');
    expect(offer.candidates).toHaveLength(1);
    expect(offer.error).toBeNull();
  });

  test('marking an answer carries the reason too', async () => {
    const { model } = recordingModel({ error: FAILURE });
    const { v, interview } = open(sitting(), model);
    const marked = await markAt(interview, { file: v.file(TODAY), line: 8, document: v.text(TODAY) });
    expect(marked?.questions).toEqual([]);
    expect(marked?.error).toBe(FAILURE);
  });

  test('with the model off, nothing composed is nothing wrong', async () => {
    const { v, interview } = open(sitting());
    const marked = await markAt(interview, { file: v.file(TODAY), line: 8, document: v.text(TODAY) });
    expect(marked?.questions).toEqual([]);
    expect(marked?.error).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Graduation: what the Interview hands the modal, and what the model reads.
// What the write does is test/graduation.test.ts.

describe('graduation', () => {
  const GRAD = {
    'Bank/q.md': '---\nkind: bank\n---\n- what are you saving up for? #register/intention ^b1\n',
    'Bank/closing.md': '---\nkind: bank\n---\n- where should we pick up? #register/intention #role/bookmark ^x-005\n',
    'Sittings/2026-09-15.md': [
      '## Asked', '',
      '> [!ask] what are you saving up for?', '> from [[Bank/q#^b1]]', '',
      'A house by the river. ^a1', '',
      '> [!ask] why the river?', '> from [[Sittings/2026-09-15#^a1]]', '',
      'Because it keeps moving. ^a3', '',
      '## Closing', '',
      '> [!ask] where should we pick up?', '> from [[Bank/closing#^x-005]]', '',
      'The river, again. ^a5', '',
    ].join('\n'),
    'Sittings/2026-09-16.md': '## Asked\n\n> [!ask] what are you saving up for?\n> from [[Bank/q#^b1]]\n\n',
  };

  test('the threads of a Sitting, with the Bookmark read off the Bank and left out', async () => {
    const { v, interview } = open(GRAD);
    const g = await interview.graduation(v.file('Sittings/2026-09-15.md'));
    expect(g.threads.map((t) => t.asks.map((a) => a.question))).toEqual([['what are you saving up for?', 'why the river?']]);
    expect(g.snapshot).toBe(v.text('Sittings/2026-09-15.md'));
  });

  test('a Piece may go to any Writing folder but the Sittings folder', async () => {
    const { v, interview } = open(GRAD);
    expect((await interview.graduation(v.file('Sittings/2026-09-15.md'))).folders).toEqual(['Pieces']);
  });

  test('with no folder to graduate into, it says where to add one', async () => {
    const { v, interview, host } = open(GRAD);
    host.settings = { ...host.settings, writingFolders: ['Sittings'] };
    await expect(interview.graduation(v.file('Sittings/2026-09-15.md'))).rejects.toThrow('Add a folder for your writing');
  });

  test('a Sitting with nothing answered has no thread to graduate', async () => {
    const { v, interview } = open(GRAD);
    await expect(interview.graduation(v.file('Sittings/2026-09-16.md'))).rejects.toBeInstanceOf(Refused);
  });

  test('the model reads the sections without their block ids', async () => {
    const { model, seen } = recordingModel({ summary: ['A river that moves.'] });
    const { v, interview } = open(GRAD, model);
    const g = await interview.graduation(v.file('Sittings/2026-09-15.md'));
    expect((await interview.summarize(g.snapshot, g.threads[0]!)).questions).toEqual(['A river that moves.']);
    await interview.suggestHeadings(g.snapshot, g.threads[0]!);
    const expected = [
      { question: 'what are you saving up for?', answer: 'A house by the river.' },
      { question: 'why the river?', answer: 'Because it keeps moving.' },
    ];
    expect(seen.summary).toEqual([expected]);
    expect(seen.headings).toEqual([expected]);
  });
});

// ---------------------------------------------------------------------------
// Ask my own: the Bank jar picked by hand. See CONTEXT.md — Ask my own.

describe('Ask my own — the shelf', () => {
  const shelfVault = () => ({
    [TODAY]: '---\n---\n\n## Asked\n\n> [!ask] asked today?\n> from [[Bank/craft#^b3]]\n\n',
    'Sittings/2026-09-14.md': '---\nanswers:\n  - "[[Bank/craft#^b1]]"\n---\n\nIt was a chair. ^y1\n',
    'Bank/craft.md': [
      '---', 'kind: bank', '---', '',
      '- what did you make? #register/episode ^b1',
      '- what did you break? #register/episode ^b2',
      '- asked today? ^b3',
      '- where should we pick up? #role/bookmark ^b4',
    ].join('\n') + '\n',
    'Bank/paused.md': '---\nkind: bank\n---\n\n- a paused question? ^p1\n',
  });

  test('every question, answered ones too, marked with where they were answered, unanswered first', async () => {
    const { v, interview } = open(shelfVault());
    const shelf = await interview.shelf(v.file(TODAY));
    expect(shelf.map((s) => [s.question.text, s.answeredIn])).toEqual([
      ['what did you break?', null],
      ['a paused question?', null],
      ['what did you make?', '2026-09-14'],
    ]);
  });

  test('a bank at weight 0 and a Target do not hide anything: the owner is choosing, not the draw', async () => {
    const notes = shelfVault();
    notes[TODAY] = '---\nabout: "[[Pieces/x]]"\n---\n\n## Asked\n\n';
    const { v, interview, host } = open(notes);
    host.settings = { ...host.settings, bankWeights: { 'paused.md': 0 } };
    expect((await interview.shelf(v.file(TODAY))).map((s) => s.question.text)).toContain('a paused question?');
  });

  test('a picked question is placed as an ordinary Ask', async () => {
    const { v, interview } = open(shelfVault());
    const sitting = v.file(TODAY);
    const made = (await interview.shelf(sitting)).find((s) => s.answeredIn);
    await interview.askShelved(sitting, made!.question);
    expect(asksIn(v, TODAY).at(-1)?.sourceRef).toBe('Bank/craft#^b1');
  });
  test('a due on the entry carries into the Ask, as it does for a draw', async () => {
    const { v, interview } = open({ [TODAY]: EMPTY_SITTING, 'Bank/craft.md': '---\nkind: bank\n---\n\n- by when? due: 2026-12-01 ^d1\n' });
    const sitting = v.file(TODAY);
    const [row] = await interview.shelf(sitting);
    await interview.askShelved(sitting, row!.question);
    expect(asksIn(v, TODAY).at(-1)).toMatchObject({ question: 'by when?', due: '2026-12-01', sourceRef: 'Bank/craft#^d1' });
  });
});

describe('Ask my own — matching', () => {
  const shelf = ['what did my father never say?', 'what do my hands remember?', 'Where did Father go?'].map(
    (text) => ({ question: { text } as never, answeredIn: null }),
  );
  test('every word of the query, in any order, any case', () => {
    expect(matchShelf(shelf, 'FATHER what').map((s) => (s.question as { text: string }).text)).toEqual([
      'what did my father never say?',
    ]);
    expect(matchShelf(shelf, 'father')).toHaveLength(2);
  });
  test('an empty query is the whole shelf', () => {
    expect(matchShelf(shelf, '  ')).toHaveLength(3);
  });
});

describe('Ask my own — a new question', () => {
  const CUSTOM = 'Bank/Custom.md';
  const asked = 'what did my father never say out loud?';

  test('makes the Custom bank, appends the words as a plain line, and asks them', async () => {
    const { v, interview, surface } = open({ [TODAY]: EMPTY_SITTING });
    await interview.askOwn(v.file(TODAY), asked);
    expect(v.text(CUSTOM)).toMatch(/^---\nkind: bank\n/);
    expect(v.text(CUSTOM).trimEnd().split('\n').at(-1)).toBe(`- ${asked}`);
    const ask = asksIn(v, TODAY).at(-1);
    expect(ask?.question).toBe(asked);
    expect(ask?.sourceRef).toBe(`Bank/Custom#^${virtualId(asked)}`);
    expect(surface.cursors.at(-1)?.path).toBe(TODAY);
    expect((await loadBank(v.app, v.file(CUSTOM), 'Bank')).map((q) => q.key)).toEqual([`${CUSTOM}#^${virtualId(asked)}`]);
  });

  test('appends after the last line, verbatim, on one line, with no id', async () => {
    const { v, interview } = open({ [TODAY]: EMPTY_SITTING, [CUSTOM]: '---\nkind: bank\n---\n\n- an older one?' });
    await interview.askOwn(v.file(TODAY), '  what did\n my father   never say out loud?  ');
    expect(v.text(CUSTOM)).toBe(`---\nkind: bank\n---\n\n- an older one?\n- ${asked}\n`);
  });

  test('words already in the Custom bank are asked, not written twice', async () => {
    const before = `---\nkind: bank\n---\n\n- ${asked} #register/relation\n`;
    const { v, interview } = open({ [TODAY]: EMPTY_SITTING, [CUSTOM]: before });
    await interview.askOwn(v.file(TODAY), asked);
    expect(v.text(CUSTOM)).toBe(before);
    expect(asksIn(v, TODAY).at(-1)?.sourceRef).toBe(`Bank/Custom#^${virtualId(asked)}`);
  });

  test('a tag and a due date typed with it are the owner’s; the Ask carries the words and the due', async () => {
    const { v, interview } = open({ [TODAY]: EMPTY_SITTING });
    await interview.askOwn(v.file(TODAY), `${asked} #register/relation due: 2026-12-01`);
    const ask = asksIn(v, TODAY).at(-1);
    expect(ask?.question).toBe(asked);
    expect(ask?.due).toBe('2026-12-01');
    expect(ask?.sourceRef).toBe(`Bank/Custom#^${virtualId(asked)}`);
  });

  test('nothing typed writes nothing', async () => {
    const { v, interview, surface } = open({ [TODAY]: EMPTY_SITTING });
    await interview.askOwn(v.file(TODAY), '   ');
    expect(v.app.vault.getAbstractFileByPath(CUSTOM)).toBeNull();
    expect(asksIn(v, TODAY)).toEqual([]);
    expect(surface.notices).toHaveLength(1);
  });

  test('a note named Custom that is not a bank is the owner’s, and is refused rather than written', async () => {
    const mine = '# Custom\n\nMy own notes.\n';
    const { v, interview, surface } = open({ [TODAY]: EMPTY_SITTING, [CUSTOM]: mine });
    await interview.askOwn(v.file(TODAY), asked);
    expect(v.text(CUSTOM)).toBe(mine);
    expect(asksIn(v, TODAY)).toEqual([]);
    expect(surface.notices.at(-1)).toContain('kind: bank');
  });
});

// ---------------------------------------------------------------------------

describe('what a link may change in the properties', () => {
  const Y = ['---', '# what this note is for', 'tags: [shed, "keys"]   # two of them', "title: 'The shed'", '', 'mood:    quiet', '---'];
  const note = (...head: string[]) => ({
    [TODAY]: [...head, '## Asked', '', '> [!ask] what is in the drawer?', '> from [[Bank/lab#^b1]]', '', 'A brass key.', ''].join('\n'),
    'Bank/lab.md': '---\nkind: bank\n---\n\n- what is in the drawer? #register/artifact ^b1\n',
  });
  const finish = async (notes: Record<string, string>) => {
    const { v, interview, surface } = open(notes);
    const document = v.text(TODAY);
    const kept = await interview.finish({ file: v.file(TODAY), line: document.split('\n').indexOf('A brass key.'), document });
    return { v, kept, notices: surface.notices, document };
  };

  test('one property is written; comments, quotes and spaces stay', async () => {
    const { v, kept, document } = await finish(note(...Y));
    expect(kept).toBe(true);
    expect(v.text(TODAY).replace('answers:\n  - "[[Bank/lab#^b1]]"\n', '').replace(/ \^[a-z0-9]{6}$/m, '')).toBe(document);
    expect(v.writes).toHaveLength(1);
  });

  test('properties that cannot be read: no id, no link, and the reason in plain words', async () => {
    const { v, kept, notices } = await finish(note('---', 'title: "The shed', 'tags: [a', '---'));
    expect(kept).toBe(false);
    expect(v.writes).toHaveLength(0);
    expect(notices).toEqual(['The properties at the top of this note cannot be read, so nothing was written. Look for a missing quote or bracket, or a name used twice, then try again.']);
  });
});

describe('a place to return to', () => {
  const OLD = 'Sittings/2026-09-14.md';
  const placed = (text: string, words?: string): Record<string, string> => ({
    [TODAY]: EMPTY_SITTING,
    [OLD]: ['---', 'return-to:', `  - "[[Sittings/2026-09-14#^y1|${text}]]"`, '  - "2026-09-14T21:00:00+00:00"', '  - "waiting"', ...(words ? [`  - "${words}"`] : []), '---', '', `${PARAGRAPH} ^y1`, ''].join('\n'),
  });

  test('what was typed a moment ago is what is returned to, and the message names it', async () => {
    const { v, interview, surface } = open({ [TODAY]: '' });
    const document = 'The latch was cold.\n';
    surface.unsaved = () => v.app.vault.process(v.file(TODAY), () => document);
    expect(await interview.leave({ file: v.file(TODAY), line: 0, document }, null)).toEqual({ left: true, said: 'Place left: “The latch was cold.” Your next sitting can start there.' });
    expect(v.text(TODAY)).toEndWith(document);
  });

  test('left a moment ago, it waits for whoever asks and is not offered', async () => {
    const { v, interview } = open({ [TODAY]: 'The latch was cold.\n' });
    await interview.leave({ file: v.file(TODAY), line: 0, document: v.text(TODAY) }, 'her hands');
    expect(await interview.offeredPlace(v.file(TODAY))).toBeNull();
    expect((await interview.waiting(null))?.says).toBe('her hands');
  });

  test('the draw offers it first; asked about, it is taken', async () => {
    const { v, interview } = open(placed('I rig', 'the hips'));
    const { drawn, place } = await interview.draw(v.file(TODAY));
    expect(drawn[0]?.pickUp).toBe(true);
    expect(place?.says).toBe('the hips');
    await interview.acceptFrom(v.file(TODAY), drawn[0]?.source as Paragraph, { question: 'why the hips?' }, place);
    expect(asksIn(v, TODAY)[0]?.sourceRef).toBe('Sittings/2026-09-14#^y1');
    expect((await interview.draw(v.file(TODAY))).place).toBeNull();
  });

  test('with its paragraph gone, the draw still has its words', async () => {
    const notes = placed('A line that is not here any more', 'the hips');
    notes[OLD] = (notes[OLD] ?? '').replace(`${PARAGRAPH} ^y1`, 'Something else.');
    const { v, interview } = open(notes);
    const { drawn, place } = await interview.draw(v.file(TODAY));
    expect(place).toMatchObject({ says: 'the hips', there: false });
    expect(drawn.every((d) => d.pickUp === undefined)).toBe(true);
  });

  test('finishing a closing answer again does not put its place before a newer one', async () => {
    const { v, interview } = open({
      [TODAY]: '## Closing\n\n> [!ask] where should we pick up?\n> from [[Bank/lab#^bm1]]\n\nThe shed.\n',
      'Bank/lab.md': '---\nkind: bank\n---\n\n- where should we pick up? #register/intention #role/bookmark ^bm1\n',
      'New.md': 'The wall.\n',
    });
    const at = () => ({ file: v.file(TODAY), line: v.text(TODAY).split('\n').findIndex((l) => l.startsWith('The shed.')), document: v.text(TODAY) });
    await interview.finish(at());
    await new Promise((r) => setTimeout(r, 1100));
    await interview.leave({ file: v.file('New.md'), line: 0, document: 'The wall.\n' }, null);
    await interview.finish(at());
    expect((await interview.waiting(null))?.says).toBe('The wall.');
  });
});
