import { describe, expect, test } from 'bun:test';
import { FOLLOW_UP_TASK, REVISIT_TASK, checkFollowUps, checkRevisit, composeFollowUps, composeRevisit, extractJson, revisitSystem, isParrot, splitDue } from '../src/bonsai';
import { CRAFT_LENS, FOLLOW_UP_LENS, STANCE } from '../src/lens';
import type { CallLog } from '../src/bonsai';
import type { BonsaiConfig } from '../src/bonsai';

/** The shipped Voices: these tests are about the transport and the checks, not the steer. */
const FOLLOW_UP_VOICE = { stance: STANCE, lens: FOLLOW_UP_LENS };
const REVISIT_VOICE = { stance: STANCE, lens: CRAFT_LENS };

const ANSWER = 'Transition Design - if it is in the service of understanding the historical setting we should introduce new ideas where the transitions exist.';

describe('checkFollowUps', () => {
  test('keeps good candidates in order, drops the bad ones', () => {
    const v = checkFollowUps(
      {
        questions: [
          'What would the opposite of a transition look like?',
          'You said transitions exist; where?',
          'Should we introduce new ideas where the transitions exist in the historical setting?',
          'Tell me more.',
          'When did a transition first feel like a door rather than a gap?',
          'What would the opposite of a transition look like?',
        ],
      },
      ANSWER,
      [], // nothing asked yet: this test is about the other rules
    );
    expect(v.kind).toBe('ok');
    if (v.kind === 'ok') {
      expect(v.value).toEqual([
        'What would the opposite of a transition look like?',
        'When did a transition first feel like a door rather than a gap?',
      ]);
    }
  });
  test('invalid when nothing survives', () => {
    const v = checkFollowUps({ questions: ['Tell me more.'] }, ANSWER, []);
    expect(v.kind).toBe('invalid');
  });
  test('invalid shape', () => {
    expect(checkFollowUps({ question: 'x?' }, ANSWER, []).kind).toBe('invalid');
  });
});

describe('isParrot', () => {
  test('the answer with a question mark is a parrot', () => {
    expect(isParrot('Should we introduce new ideas where the transitions exist in the historical setting?', ANSWER)).toBe(true);
  });
  test('a fresh question is not', () => {
    expect(isParrot('What did the first transition you noticed look like?', ANSWER)).toBe(false);
  });
});

describe('composeFollowUps with a fake server', () => {
  const cfg = (replies: string[]): BonsaiConfig => {
    let i = 0;
    return {
      baseUrl: 'http://fake',
      model: 'fake',
      fetcher: async () => ({
        status: 200,
        text: JSON.stringify({ choices: [{ message: { content: replies[Math.min(i++, replies.length - 1)] } }] }),
      }),
    };
  };
  test('returns the kept questions', async () => {
    const out = await composeFollowUps(cfg(['{"questions":["What happened the first time?","Tell me more."]}']), 'q?', ANSWER, [], [], 'me', FOLLOW_UP_VOICE);
    expect(out).toEqual(['What happened the first time?']);
  });
  test('retries once, then gives up empty', async () => {
    const out = await composeFollowUps(cfg(['{"questions":["Tell me more."]}', '{"questions":["Still no."]}']), 'q?', ANSWER, [], [], 'me', FOLLOW_UP_VOICE);
    expect(out).toEqual([]);
  });
  test('stopped after a reply, no retry and no second arm leaves', async () => {
    let calls = 0;
    const stop = new AbortController();
    const c = cfg(['not json']);
    const f = c.fetcher;
    c.fetcher = (u, i) => { calls++; stop.abort(); return f(u, i); };
    c.signal = stop.signal;
    expect(await composeFollowUps(c, 'q?', ANSWER, [], [], 'me', FOLLOW_UP_VOICE)).toEqual([]);
    expect(calls).toBe(1);
  });

  test('abstain is empty without retry', async () => {
    let calls = 0;
    const c = cfg(['{"abstain":true}']);
    const f = c.fetcher;
    c.fetcher = (u, i) => { calls++; return f(u, i); };
    expect(await composeFollowUps(c, 'q?', ANSWER, [], [], 'me', FOLLOW_UP_VOICE)).toEqual([]);
    expect(calls).toBe(1);
  });

  // The thread so far, root first, then the answer being followed. Both arms
  // carry it: the second drops only the line the model re-issues.
  test('the earlier questions and answers of the thread come before the one being followed', async () => {
    const sent: string[] = [];
    const c: BonsaiConfig = {
      baseUrl: 'http://fake',
      model: 'fake',
      fetcher: async (_url, init) => {
        sent.push((JSON.parse(init.body ?? "") as { messages: { content: string }[] }).messages[1]?.content ?? '');
        return { status: 200, text: JSON.stringify({ choices: [{ message: { content: '{"questions":["Tell me more."]}' } }] }) };
      },
    };
    const earlier = [
      { question: 'what are you saving up for?', answer: 'A house by the river.' },
      { question: 'why the river?', answer: 'Because it keeps moving.' },
    ];
    await composeFollowUps(c, 'what moves you, then?', 'People who stay.', earlier, [], 'me', FOLLOW_UP_VOICE);
    const thread =
      'Earlier in this thread:\n\nQuestion: what are you saving up for?\nAnswer:\nA house by the river.\n\n' +
      'Question: why the river?\nAnswer:\nBecause it keeps moving.\n\n';
    expect(sent[0]).toBe(`${thread}Question asked: what moves you, then?\n\nAnswer:\nPeople who stay.`);
    // The retry inside the first arm repeats the first message; the second arm is the last.
    expect(sent[sent.length - 1]).toBe(`${thread}Answer:\nPeople who stay.`);
  });
});

// A Revisit is shown a paragraph, not a question and its answer. It used the
// Follow-up's prompt until 2026-09-28, which told the model it was reading an
// answer to a question it was never shown.
describe('the Revisit has its own prompt', () => {
  test('it describes a paragraph, and no question the paragraph answered', () => {
    expect(REVISIT_TASK).not.toBe(FOLLOW_UP_TASK);
    expect(REVISIT_TASK).toContain('paragraph');
    expect(REVISIT_TASK).not.toContain('the question they were asked');
  });
});

// Nothing configured, nothing leaves. A key is sent as a bearer token when
// the owner set one, and never logged: `CallLog` carries the job, the timing
// and the outcome, and no part of the request.
describe('the API key', () => {
  const seen: { headers: Record<string, string>; logs: CallLog[] } = { headers: {}, logs: [] };
  const cfg = (apiKey?: string): BonsaiConfig => {
    seen.headers = {};
    seen.logs = [];
    const c: BonsaiConfig = {
      baseUrl: 'http://fake',
      model: 'fake',
      fetcher: async (_url, init) => {
        seen.headers = init.headers;
        return { status: 200, text: JSON.stringify({ choices: [{ message: { content: '{"abstain":true}' } }] }) };
      },
      onLog: (e) => seen.logs.push(e),
    };
    if (apiKey !== undefined) c.apiKey = apiKey;
    return c;
  };

  test('no key configured: no Authorization header at all', async () => {
    await composeFollowUps(cfg(), 'q?', ANSWER, [], [], 'me', FOLLOW_UP_VOICE);
    expect(Object.keys(seen.headers)).toEqual(['Content-Type', 'Connection']);
  });

  test('an empty or blank key is no key', async () => {
    await composeFollowUps(cfg('   '), 'q?', ANSWER, [], [], 'me', FOLLOW_UP_VOICE);
    expect(seen.headers['Authorization']).toBeUndefined();
  });

  test('a key is sent as a bearer token, trimmed', async () => {
    await composeFollowUps(cfg(' sk-secret '), 'q?', ANSWER, [], [], 'me', FOLLOW_UP_VOICE);
    expect(seen.headers['Authorization']).toBe('Bearer sk-secret');
  });

  test('the key is never in the log', async () => {
    await composeFollowUps(cfg('sk-secret'), 'q?', ANSWER, [], [], 'me', FOLLOW_UP_VOICE);
    expect(seen.logs.length).toBeGreaterThan(0);
    expect(JSON.stringify(seen.logs)).not.toContain('sk-secret');
  });
});

describe('splitDue', () => {
  test('no marker: the question, trimmed', () => {
    expect(splitDue('  What happened?  ')).toEqual({ question: 'What happened?' });
  });
  test('marker after the question mark', () => {
    expect(splitDue('What surprised you? (due +7d)')).toEqual({ question: 'What surprised you?', dueDays: 7 });
  });
  test('marker before a closing question mark keeps the mark on the question', () => {
    expect(splitDue('What surprised you (due +14d)?')).toEqual({ question: 'What surprised you?', dueDays: 14 });
  });
  test('a marker not at the end is left alone', () => {
    expect(splitDue('(due +7d) what?')).toEqual({ question: '(due +7d) what?' });
  });
});

describe('composeRevisit with a fake server', () => {
  const PARAGRAPH =
    'The buffaloes on the Koramangala road did not look up when the trucks passed. I wrote that down and never used it.';
  const capture = (replies: string[]) => {
    let i = 0;
    const bodies: string[] = [];
    const log: CallLog[] = [];
    const cfg: BonsaiConfig = {
      baseUrl: 'http://fake',
      model: 'fake',
      onLog: (e) => log.push(e),
      fetcher: async (_url, init) => {
        bodies.push(init.body ?? "");
        return {
          status: 200,
          text: JSON.stringify({ choices: [{ message: { content: replies[Math.min(i++, replies.length - 1)] } }] }),
        };
      },
    };
    return { cfg, bodies, log };
  };

  test('frames the paragraph, keeps fresh questions, logs the job as revisit', async () => {
    const { cfg, bodies, log } = capture([
      '{"questions":["What did the buffaloes see that you left out?","You wrote that down; why?","Tell me more."]}',
    ]);
    const out = await composeRevisit(cfg, PARAGRAPH, 'in 2021, for Branch Magazine', [], REVISIT_VOICE);
    expect(out).toEqual([{ question: 'What did the buffaloes see that you left out?' }]);
    const sent = JSON.parse(bodies[0] as string) as { messages: { role: string; content: string }[] };
    expect(sent.messages[1]?.content).toBe(`Something they wrote in 2021, for Branch Magazine:\n\n${PARAGRAPH}`);
    expect(log.map((e) => e.job)).toEqual(['revisit']);
    expect(log[0]?.outcome).toBe('ok');
  });

  // Every Revisit has a Lens since 2026-09-29: the where-to-look list moved
  // into it, so there is no prompt without one. It is sent verbatim, last.
  test('the Lens is sent verbatim, at the end of the system prompt', async () => {
    const reply = '{"questions":["What did the buffaloes see that you left out?"]}';
    const lensed = capture([reply]);
    const LENS = 'Look for what happened, in order, before you look for what it means.\n\n1. A moment named.';
    await composeRevisit(lensed.cfg, PARAGRAPH, 'in 2021', [], { stance: STANCE, lens: LENS });
    const system = (JSON.parse(lensed.bodies[0] as string) as { messages: { content: string }[] }).messages[0]?.content ?? '';
    expect(system).toBe(revisitSystem({ stance: STANCE, lens: LENS }));
    expect(system.endsWith(LENS)).toBe(true);
  });

  test('a trailing (due +7d) marker is stripped from the question and returned as dueDays', async () => {
    const { cfg } = capture([
      '{"questions":["Go read one page of Reve tonight; what surprised you? (due +7d)","Which word did you look up first? (due +3d)?","What does the first sentence mean?"]}',
    ]);
    const out = await composeRevisit(cfg, PARAGRAPH, 'in what they wrote about wanting to learn Dutch', [], { stance: STANCE, lens: 'reach for a rung' });
    expect(out).toEqual([
      { question: 'Go read one page of Reve tonight; what surprised you?', dueDays: 7 },
      { question: 'Which word did you look up first?', dueDays: 3 },
      { question: 'What does the first sentence mean?' },
    ]);
  });

  test('empty after the retry also fails, so the pane falls back', async () => {
    const { cfg, log } = capture(['{"questions":["Tell me more."]}', 'no json here']);
    expect(await composeRevisit(cfg, PARAGRAPH, 'in 2020, in a draft they set down', [], REVISIT_VOICE)).toEqual([]);
    expect(log.length).toBe(2);
  });
});

describe('a follow-up never re-asks the question that was just answered', () => {
  const asked = 'What is one specific area where you feel the pressure to evolve is most intense right now?';
  const answer = '1. Dating - making friends is much harder now\n2. Going out - I have to drive long distances\n3. Finding reasons to stay healthy';

  test('the same question back is dropped, whatever the answer looked like', () => {
    const v = checkFollowUps({ questions: [asked] }, answer, [asked]);
    expect(v.kind).toBe('invalid');
    if (v.kind === 'invalid') expect(v.reason).toContain('re-asks');
  });

  test('so is a re-ask built only from the words of the question', () => {
    const trimmed = 'What is one specific area where the pressure to evolve is most intense?';
    expect(checkFollowUps({ questions: [trimmed] }, answer, [asked]).kind).toBe('invalid');
  });

  test('the check reaches exactly as far as isParrot: one new content word passes it', () => {
    // Not an aspiration, a boundary. What was measured is the verbatim echo;
    // a re-ask that brings a word of its own is left to the model's prompt.
    const reworded = 'Which specific area right now do you feel the pressure to evolve most intense?';
    expect(checkFollowUps({ questions: [reworded] }, answer, [asked]).kind).toBe('ok');
  });

  test('a question that opens one of the three is kept', () => {
    const fresh = 'What made it easier to date friends than to date strangers?';
    const v = checkFollowUps({ questions: [asked, fresh] }, answer, [asked]);
    expect(v.kind).toBe('ok');
    if (v.kind === 'ok') expect(v.value).toEqual([fresh]);
  });

  test('the set is what the check runs on: empty lets the re-ask through', () => {
    // This is the defect the set exists to close. Until 2026-09-16 the Revisit
    // path had no set at all, so it ran exactly like this, always.
    expect(checkFollowUps({ questions: [asked] }, answer, []).kind).toBe('ok');
  });

  test('every question in the set is checked, not just the first', () => {
    const earlier = 'What makes repetition of our conditions hopeless or energizing?';
    const v = checkFollowUps({ questions: [earlier] }, answer, [asked, earlier]);
    expect(v.kind).toBe('invalid');
    if (v.kind === 'invalid') expect(v.reason).toContain(earlier);
  });
});

// ---------------------------------------------------------------------------
// The Proposal's half of "bonsai judges, code arbitrates" (CONTEXT.md). These
// four functions are the whole distance between a model's output and a typed
// Link written into the vault on both ends, and until 2026-09-16 no test
// imported any of them.

describe('extractJson', () => {
  test('a bare object', () => {
    expect(extractJson('{"relation":"echoes"}')).toEqual({ relation: 'echoes' });
  });
  test('inside a code fence, labelled or not', () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('```\n{"a":1}\n```')).toEqual({ a: 1 });
  });
  test('with prose either side of it', () => {
    expect(extractJson('Sure! {"a":1} hope that helps.')).toEqual({ a: 1 });
  });
  test('the first BALANCED object, so a nested one comes back whole', () => {
    expect(extractJson('{"a":{"b":2},"c":3}')).toEqual({ a: { b: 2 }, c: 3 });
  });
  test('a closing brace inside a string does not end the object', () => {
    expect(extractJson('{"quote":"a } brace, mid-sentence"}')).toEqual({ quote: 'a } brace, mid-sentence' });
  });
  test('an escaped quote inside a string does not end the string', () => {
    expect(extractJson('{"quote":"she said \\"no\\" and left"}')).toEqual({ quote: 'she said "no" and left' });
  });
  test('no object at all, and an object that will not parse, are both null', () => {
    expect(extractJson('I would rather not.')).toBeNull();
    expect(extractJson('{"a": }')).toBeNull();
  });
});


describe('checkRevisit', () => {
  const PARAGRAPH = 'The map only aligned after I georeferenced it against the survey sheet.';

  test('the due marker comes off before the checks and back on the kept question', () => {
    expect(checkRevisit({ questions: ['which bone did you weight it to (due +3d)?'] }, PARAGRAPH, [])).toEqual({
      kind: 'ok',
      value: [{ question: 'which bone did you weight it to?', dueDays: 3 }],
    });
  });

  test('the asked set reaches a candidate carrying a due marker', () => {
    expect(
      checkRevisit(
        { questions: ['what broke in the rig?', 'which bone did you weight it to (due +3d)?'] },
        PARAGRAPH,
        ['what broke in the rig?'],
      ),
    ).toEqual({ kind: 'ok', value: [{ question: 'which bone did you weight it to?', dueDays: 3 }] });
  });

  test('nothing survives the asked set, so the whole output is invalid and the pane falls back', () => {
    expect(checkRevisit({ questions: ['what broke in the rig?'] }, PARAGRAPH, ['what broke in the rig?']))
      .toMatchObject({ kind: 'invalid' });
  });

  test('a missing questions array is named', () => {
    expect(checkRevisit({ answer: 'no' }, PARAGRAPH, [])).toEqual({ kind: 'invalid', reason: 'missing "questions" array' });
  });

  // The candidate goes through the checks whole, so its due date is never
  // matched back up to it by text afterwards. Two candidates that read the
  // same are one question, and it keeps the first date offered.
  test('two candidates that read the same are one, and it keeps the first date', () => {
    expect(
      checkRevisit({ questions: ['explain it back to me? (due +3d)', 'explain it back to me? (due +7d)'] }, PARAGRAPH, []),
    ).toEqual({ kind: 'ok', value: [{ question: 'explain it back to me?', dueDays: 3 }] });
  });
});

// The reply budget reaches the wire.
//
// It was a compiled-in 256 until 2026-09-18, and 256 is shared with the
// REASONING block most current models now emit: the whole budget went to
// thinking, `content` came back '' with `finish_reason: 'length'`, and
// `extractJson('')` returned null, so the composer abstained. Measured against
// Ollama 0.30.11, four of six local models returned nothing at 256. A setting
// nobody can see reaching the request is no setting at all.
describe('the reply budget', () => {
  const sent: Record<string, unknown>[] = [];
  const spy = (maxTokens?: number): BonsaiConfig => ({
    baseUrl: 'http://fake',
    model: 'fake',
    ...(maxTokens === undefined ? {} : { maxTokens }),
    fetcher: async (_url, init) => {
      sent.push(JSON.parse(init.body ?? "") as Record<string, unknown>);
      return {
        status: 200,
        text: JSON.stringify({ choices: [{ message: { content: '{"abstain": true}' } }] }),
      };
    },
  });

  test('what the setting says is what the endpoint is asked for', async () => {
    sent.length = 0;
    await composeFollowUps(spy(777), 'q?', ANSWER, [], [], 'me', FOLLOW_UP_VOICE);
    expect(sent[0]?.['max_tokens']).toBe(777);
  });

  test('unset falls back to a budget with room to think in', async () => {
    sent.length = 0;
    await composeFollowUps(spy(), 'q?', ANSWER, [], [], 'me', FOLLOW_UP_VOICE);
    expect(sent[0]?.['max_tokens']).toBe(2048);
  });
});

// Marking an answer again sends the same request. At temperature 0 that is
// the same reply, so "mark again for others" offered the questions the owner
// had just dismissed (2026-09-28). A Follow-up is sampled; every other job
// stays at 0, where a result can be measured and repeated.
describe('temperature', () => {
  const sent: Record<string, unknown>[] = [];
  const spy: BonsaiConfig = {
    baseUrl: 'http://fake',
    model: 'fake',
    fetcher: async (_url, init) => {
      sent.push(JSON.parse(init.body ?? "") as Record<string, unknown>);
      return { status: 200, text: JSON.stringify({ choices: [{ message: { content: '{"abstain": true}' } }] }) };
    },
  };

  test('a Follow-up is sampled, so asking again can find other questions', async () => {
    sent.length = 0;
    await composeFollowUps(spy, 'q?', ANSWER, [], [], 'me', FOLLOW_UP_VOICE);
    expect(sent[0]?.['temperature']).toBeGreaterThan(0);
  });

  test('a Revisit stays at 0', async () => {
    sent.length = 0;
    await composeRevisit(spy, 'The map aligned against the survey sheet.', 'in 2021', [], REVISIT_VOICE);
    expect(sent[0]?.['temperature']).toBe(0);
  });
});

// A truncated reply is an error, not an abstention.
//
// The two are opposite facts and were reported identically until 2026-09-18:
// an abstain is the model saying it has nothing to ask, and the composer must
// not go around it; an empty reply is the model never getting to speak. The
// log has to be able to tell them apart, and the reason has to name the
// setting that fixes it.
describe('an empty reply', () => {
  const logs: CallLog[] = [];
  const replying = (choice: Record<string, unknown>): BonsaiConfig => ({
    baseUrl: 'http://fake',
    model: 'fake',
    onLog: (e) => logs.push(e),
    fetcher: async () => ({ status: 200, text: JSON.stringify({ choices: [choice] }) }),
  });

  test('cut off mid-budget is an error that names the setting', async () => {
    logs.length = 0;
    const out = await composeFollowUps(replying({ finish_reason: 'length', message: { content: '' } }), 'q?', ANSWER, [], [], 'me', FOLLOW_UP_VOICE);
    expect(out).toEqual([]);
    // Twice: a failed first arm falls through to the answer-only arm, which
    // truncates the same way. Wasteful on this path, harmless, and the second
    // arm is there for a model that choked on the longer prompt.
    expect(logs.map((l) => l.outcome)).toEqual(['error', 'error']);
    expect(logs[0]?.reason).toContain('Reply budget');
    expect(logs[0]?.reason).toContain('2048');
  });

  test('empty for any other reason is still an error, and says which', async () => {
    logs.length = 0;
    await composeFollowUps(replying({ finish_reason: 'stop', message: { content: '   ' } }), 'q?', ANSWER, [], [], 'me', FOLLOW_UP_VOICE);
    expect(logs.map((l) => l.outcome)).toEqual(['error', 'error']);
    expect(logs[0]?.reason).toContain('finish_reason: stop');
  });

  // The distinction this exists to protect: an abstain is content, and stays
  // an abstain. One attempt, no retry, no error.
  test('an abstain is not an error', async () => {
    logs.length = 0;
    const out = await composeFollowUps(replying({ finish_reason: 'stop', message: { content: '{"abstain": true}' } }), 'q?', ANSWER, [], [], 'me', FOLLOW_UP_VOICE);
    expect(out).toEqual([]);
    expect(logs.map((l) => l.outcome)).toEqual(['abstain']);
  });
});
