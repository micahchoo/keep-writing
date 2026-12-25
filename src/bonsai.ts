// bonsai-27b client. Three jobs, and two of them are the same interviewer:
// compose a Follow-up, compose a Revisit (the interviewer again, over an old
// paragraph, with its own prompt), and compose an Invitation.
//
// The Invitation is the one that is not an interview. See INVITATION_TASK.
//
// There was a third until 2026-09-17 — proposeRelation, which read a fresh
// answer against five lexically-near blocks and named a relation between
// them. It produced one link in the vault's life, and it ran on every answer.
// The four relations it proposed were cut the same day.
//
// Contract (CONTEXT.md, "Bonsai judges, code arbitrates"): one job per call,
// small payload, temperature 0, JSON out, every candidate measured in code
// against the Asked set, one retry with the rejection attached, then drop.
// Abstain is always a legal answer. One exception to the temperature: see
// TEMPERATURE.
//
// No import from "obsidian". The caller injects a fetch-like function so the
// plugin can pass requestUrl and a script can pass global fetch.

export type Fetcher = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
) => Promise<{ status: number; text: string }>;

export interface CallLog {
  job: 'follow-up' | 'revisit' | 'invitation' | 'summary' | 'headings';
  attempt: number;
  ms: number;
  outcome: 'ok' | 'abstain' | 'invalid' | 'error';
  reason?: string;
}

export interface BonsaiConfig {
  baseUrl: string;
  model: string;
  fetcher: Fetcher;
  /**
   * Bearer token for the endpoint. Absent or empty for a local server, which
   * is the shipped default and wants no key. It is sent in a header and
   * NEVER logged: `CallLog` carries the job, the timing and the outcome, and
   * no part of the request.
   */
  apiKey?: string;
  /**
   * Ceiling on the reply, NOT a target: a model that stops early costs what it
   * generated, so headroom is close to free. It was a compiled-in 256 until
   * 2026-09-18, which is ample for the three questions a reply carries and far
   * too little for the REASONING most current models emit first — the whole
   * budget went to thinking, `content` came back empty with
   * `finish_reason: 'length'`, and the composer read that as abstention.
   * Measured against Ollama 0.30.11: four of six local models returned nothing
   * at 256.
   */
  maxTokens?: number;
  timeoutMs?: number;
  /** One wait for all the requests of a job and its second try: a reply that cannot be used is asked for again, up to four times. */
  within?: { ms: number; since: number | null };
  onLog?: (entry: CallLog) => void;
  /** Aborted, no further call leaves: not a retry, not a second arm. A call already out is not recalled. */
  signal?: AbortSignal;
}

const DEFAULT_TIMEOUT_MS = 30_000;

/** Nothing came in time. The server may well be at work still, so nothing else is sent after it. */
class Late extends Error {
  constructor(ms: number) {
    super(ms < 60_000 ? `timeout after ${ms} ms` : `no usable answer in ${Math.round(ms / 60_000)} minutes`);
  }
}

const DEFAULT_MAX_TOKENS = 2048;

// Phrases that refer to the conversation itself. A follow-up must read as a
// fresh question, not as a reply.
const SELF_REFERENCE = [
  'you said',
  'you mentioned',
  'you wrote',
  'you described',
  'earlier you',
  'as you mentioned',
  'as you said',
  'in your answer',
  'your answer',
  'you told me',
  'you just',
];

// ---------------------------------------------------------------------------
// Transport

type Rejected = { output: string; reason: string };

type Verdict<T> =
  | { kind: 'ok'; value: T }
  | { kind: 'abstain' }
  | { kind: 'invalid'; reason: string };

type Message = { role: 'system' | 'user' | 'assistant'; content: string };

/**
 * Every job runs at 0, where a result can be measured and repeated, except
 * the Follow-up. The owner asks for another Follow-up by marking the answer
 * again, which sends the same request; at 0 that is the same reply, so the
 * questions they had just dismissed came back (2026-09-28). The checks still
 * run on whatever is sampled.
 */
const TEMPERATURE: Record<CallLog['job'], number> = {
  'follow-up': 0.8,
  revisit: 0,
  invitation: 0,
  summary: 0,
  headings: 0,
};

async function chat(cfg: BonsaiConfig, job: CallLog['job'], messages: Message[]): Promise<string> {
  const url = cfg.baseUrl.replace(/\/+$/, '') + '/chat/completions';
  const body = JSON.stringify({
    model: cfg.model,
    temperature: TEMPERATURE[job],
    max_tokens: cfg.maxTokens ?? DEFAULT_MAX_TOKENS,
    messages,
  });
  const { within } = cfg;
  if (within) within.since ??= Date.now();
  const whole = within?.ms ?? cfg.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timeoutMs = whole - (within ? Date.now() - (within.since ?? 0) : 0);
  if (timeoutMs <= 0) throw new Late(whole);
  // Not kept open for the next one: when a connection that was used before breaks, the app sends the request again by
  // itself, also one that was stopped (8 of 8, 2026-12-23).
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Connection: 'close' };
  const key = cfg.apiKey?.trim();
  if (key) headers['Authorization'] = `Bearer ${key}`;

  // `window.setTimeout`, not the bare global: Obsidian can put a plugin's view
  // in a popout window, and a timer taken off the wrong window outlives it.
  // Obsidian's community review flags the bare call. `bun test` defines
  // `window` — the fake-server tests below run this line — but `bun -e` does
  // not, so a script that imports this module needs a browser-ish global.
  let timer: number | undefined; // what the DOM's setTimeout returns, not node's Timeout
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Late(whole)), timeoutMs);
  });
  try {
    const res = await Promise.race([
      cfg.fetcher(url, { method: 'POST', headers, body }),
      timeout,
    ]);
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`HTTP ${res.status}: ${res.text.slice(0, 200)}`);
    }
    const parsed = JSON.parse(res.text) as {
      choices?: { finish_reason?: string; message?: { content?: string } }[];
    };
    const choice = parsed.choices?.[0];
    const content = choice?.message?.content;
    if (typeof content !== 'string') throw new Error('no message content in response');
    // An empty reply is NOT the model declining. `{"abstain": true}` is how it
    // declines, and that is content. Empty means it wrote nothing, and
    // `finish_reason` says whether it was cut off: most current models think
    // before they answer, and the thinking comes out of this same budget, so
    // the whole of it can go before a single word is written. Until
    // 2026-09-18 this returned '' and let `extractJson` fail, which logged
    // `invalid`, burned the retry re-truncating, and finally read as an
    // abstain — the opposite fact, reported identically.
    if (content.trim() === '') {
      const budget = cfg.maxTokens ?? DEFAULT_MAX_TOKENS;
      throw new Error(
        choice?.finish_reason === 'length'
          ? `empty reply: used the whole ${budget}-token budget before answering — raise "Reply budget" in settings`
          : `empty reply (finish_reason: ${choice?.finish_reason ?? 'absent'})`,
      );
    }
    return content;
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Defensive JSON

/** Strip code fences, then return the first balanced {...} object, or null. */
export function extractJson(raw: string): unknown {
  const text = raw.replace(/```[a-zA-Z]*\s*/g, '').replace(/```/g, '');
  const start = text.indexOf('{');
  if (start < 0) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(text.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function isAbstain(obj: unknown): boolean {
  return typeof obj === 'object' && obj !== null && (obj as { abstain?: unknown }).abstain === true;
}

function wordCount(s: string): number {
  return s.trim().split(/\s+/).filter(Boolean).length;
}

// ---------------------------------------------------------------------------
// Generic job runner: call, check, retry once with the rejection attached.

/**
 * How a job ended. `abstain` is the model declining, which is a legal answer
 * and must not be worked around; `failed` is transport trouble or output the
 * checks rejected twice, which a caller may answer with a second arm, unless it
 * was `late`: the server still has the first request, and a second would only
 * stand behind it.
 */
type JobResult<T> = { kind: 'ok'; value: T } | { kind: 'abstain' } | { kind: 'failed'; late?: boolean };

function valueOrNull<T>(r: JobResult<T>): T | null {
  return r.kind === 'ok' ? r.value : null;
}

async function runJob<T>(
  cfg: BonsaiConfig,
  job: CallLog['job'],
  system: string,
  user: string,
  check: (obj: unknown) => Verdict<T>,
): Promise<JobResult<T>> {
  let rejected: Rejected | undefined;

  for (let attempt = 1; attempt <= 2; attempt++) {
    if (cfg.signal?.aborted) return { kind: 'abstain' };
    // The retry is a real exchange: the model's rejected turn, then the
    // reason. Measured 2026-09-13 at temperature 0, bonsai repeats a rejected
    // answer under this shape as readily as under a correction appended to the
    // user message, so the retry is one attempt and never more.
    const messages: Message[] = [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ];
    if (rejected) {
      messages.push({ role: 'assistant', content: rejected.output });
      messages.push({
        role: 'user',
        content: `Rejected: ${rejected.reason}.\nAnswer again, differently, or reply {"abstain": true}.`,
      });
    }

    const started = Date.now();
    let raw: string;
    try {
      raw = await chat(cfg, job, messages);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      cfg.onLog?.({ job, attempt, ms: Date.now() - started, outcome: 'error', reason });
      return { kind: 'failed', late: err instanceof Late };
    }
    const ms = Date.now() - started;

    const obj = extractJson(raw);
    if (obj === null) {
      rejected = { output: raw.trim().slice(0, 400), reason: 'no JSON object found in output' };
      cfg.onLog?.({ job, attempt, ms, outcome: 'invalid', reason: rejected.reason });
      continue;
    }
    if (isAbstain(obj)) {
      cfg.onLog?.({ job, attempt, ms, outcome: 'abstain' });
      return { kind: 'abstain' };
    }
    const verdict = check(obj);
    if (verdict.kind === 'ok') {
      cfg.onLog?.({ job, attempt, ms, outcome: 'ok' });
      return { kind: 'ok', value: verdict.value };
    }
    if (verdict.kind === 'abstain') {
      cfg.onLog?.({ job, attempt, ms, outcome: 'abstain' });
      return { kind: 'abstain' };
    }
    rejected = { output: JSON.stringify(obj).slice(0, 400), reason: verdict.reason };
    cfg.onLog?.({ job, attempt, ms, outcome: 'invalid', reason: verdict.reason });
  }
  return { kind: 'failed' };
}

// ---------------------------------------------------------------------------
// Follow-up

const MAX_FOLLOW_UPS = 3;
const MAX_FOLLOW_UP_WORDS = 30;

/** The Follow-up's task and contract. Who asks and where to look are the owner's: `followUpSystem`. */
export const FOLLOW_UP_TASK = `A person is being interviewed so that their own words become the material for their writing. You are shown the question they were asked and the answer they wrote, and sometimes the questions and answers earlier in the same thread. Compose the next question about the latest answer.

Reply with a JSON object and nothing else:
{"questions": ["...", "...", "..."]}

Give up to three candidate questions, best first. Each one:
- is a single question, ending with "?", in plain words, under 25 words;
- asks for something only this person can answer and that you cannot guess from the answer;
- reaches for something concrete: a specific time this happened, a real example, a choice they made, a contrast between two things they named, or a consequence they have not stated;
- may use their own terms, but never hands their answer back to them as a question;
- is never the question they were just asked, in any wording. They have answered it. An answer that names three things where the question asked for one is still an answer;
- does not refer to the conversation ("you said", "earlier", "your answer").
Do not explain. Do not praise the answer.`;

/** Who asks and where to look: the owner's part of a composer's prompt (lens.ts). */
export interface Voice {
  /** One sentence naming the interviewer. */
  stance: string;
  /** Where to look, and anything else that steers. Appended last. */
  lens: string;
}

/**
 * Pure: a prompt from its two parts. The task and the contract are fixed,
 * because the code checks every reply against them; the owner's steer can
 * change where the model looks and never what a reply must be.
 */
function joined(head: string, task: string, lens: string): string {
  return `${head}${task}\n\n${lens.trim()}`;
}

export function followUpSystem(voice: Voice): string {
  return joined(`${voice.stance.trim()} `, FOLLOW_UP_TASK, voice.lens);
}

export function revisitSystem(voice: Voice, isFramed = true): string {
  return joined(`${voice.stance.trim()} `, isFramed ? REVISIT_TASK : REVISIT_TASK.replace(WHEN_AND_WHERE, ''), voice.lens);
}

/** No Stance: an Invitation is not an interview, and its measured prompt names no interviewer. */
export function invitationSystem(lens: string): string {
  return joined('', INVITATION_TASK, lens);
}

/**
 * Pure: the model's `questions`, keeping the ones that pass the code checks,
 * in the model's order. A candidate fails when it is not a question, parrots
 * the answer, re-asks `asked`, refers to the conversation, or runs long. The
 * whole output is invalid only when no candidate survives.
 *
 * `asked` is every question already put to the owner about these words: for a
 * Follow-up, the questions of the Sitting it is composed in; for a Revisit,
 * the questions already asked from the source block. It is REQUIRED and never
 * defaults. Before 2026-09-16 the Revisit path had no such set at all, so a
 * composed Revisit was measured against nothing. Pass `[]` only where there
 * is genuinely nothing to duplicate, and say so at the call site.
 * Measured 2026-09-13 on the Sitting
 * "Not ready for?": asked "What is one specific area…" and answered with
 * three, bonsai returned that same question three times over, at temperature
 * 0, in prose and in list form alike. It reads the question as still open
 * and re-issues it. Nothing else in the checks caught it, so the pane offered
 * the owner the question they had just answered, and accepting it would have
 * written the same Ask again.
 */
export function checkFollowUps(obj: unknown, answer: string, asked: string[]): Verdict<string[]> {
  const questions = questionsIn(obj);
  if (questions.kind !== 'ok') return questions;
  return keptOrWhyNot(keepQuestions(questions.value, (q) => q, answer, asked));
}

/**
 * Pure: the `questions` array of a model reply, as strings. The one place that
 * knows the wire shape — the checks below never see it, which is what lets a
 * Revisit run them over candidates that carry a due date too.
 */
function questionsIn(obj: unknown): Verdict<string[]> {
  if (typeof obj !== 'object' || obj === null) return { kind: 'invalid', reason: 'output is not an object' };
  const raw = (obj as { questions?: unknown }).questions;
  if (!Array.isArray(raw)) return { kind: 'invalid', reason: 'missing "questions" array' };
  return { kind: 'ok', value: raw.filter((q): q is string => typeof q === 'string') };
}

/** What the checks kept, and every reason they gave for the rest. */
interface Kept<T> {
  kept: T[];
  reasons: string[];
}

/** Pure: a Kept as a Verdict. Invalid only when nothing survived. */
function keptOrWhyNot<T>(k: Kept<T>): Verdict<T[]> {
  if (k.kept.length === 0) return { kind: 'invalid', reason: k.reasons.join('; ') || 'no usable question' };
  return { kind: 'ok', value: k.kept };
}

/**
 * Pure: the checks themselves, over whatever carries the question — a bare
 * string for a Follow-up, a RevisitCandidate with its due date for a Revisit.
 * Items come back whole and in the model's order, so nothing has to be matched
 * back up by text afterwards.
 *
 * Before 2026-09-17 a Revisit reached these by building a `{questions: [...]}`
 * payload nobody had sent and then re-finding each candidate by string
 * equality, which quietly dropped the due date of any second candidate whose
 * question read the same.
 */
function keepQuestions<T>(items: T[], question: (item: T) => string, answer: string, asked: string[]): Kept<T> {
  const seen = new Set<string>();
  const kept: T[] = [];
  const reasons: string[] = [];
  for (const item of items) {
    const q = question(item).trim();
    const key = normalize(q);
    if (!q || seen.has(key)) continue;
    seen.add(key);
    if (!q.endsWith('?')) { reasons.push(`"${q}" does not end with "?"`); continue; }
    if (wordCount(q) > MAX_FOLLOW_UP_WORDS) { reasons.push(`"${q}" is longer than ${MAX_FOLLOW_UP_WORDS} words`); continue; }
    if (isParrot(q, answer)) { reasons.push(`"${q}" repeats the answer back`); continue; }
    const reAsked = asked.find((a) => a.trim() && isParrot(q, a));
    if (reAsked) { reasons.push(`"${q}" re-asks "${reAsked}"`); continue; }
    const lower = q.toLowerCase();
    const hit = SELF_REFERENCE.find((p) => lower.includes(p));
    if (hit) { reasons.push(`"${q}" refers to the conversation ("${hit}")`); continue; }
    kept.push(item);
    if (kept.length === MAX_FOLLOW_UPS) break;
  }
  return { kept, reasons };
}

function normalize(s: string): string {
  return s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * A parrot is the answer handed back with a question mark. Two tests:
 * the normalized question equals the normalized answer, or the question is a
 * long run of words that all already sit in the answer (six or more content
 * words, every one of them present).
 */
export function isParrot(question: string, answer: string): boolean {
  const nq = normalize(question);
  const na = normalize(answer);
  if (nq === na) return true;
  if (nq.length > 20 && na.includes(nq)) return true;

  const answerWords = new Set(na.split(' '));
  const questionWords = nq.split(' ').filter((w) => w.length >= 4);
  if (questionWords.length < 6) return false;
  return questionWords.every((w) => answerWords.has(w));
}

/**
 * Compose up to three follow-up questions from the question that was asked
 * and the whole answer, best first. No quote is required: the model gets the
 * answer as context and its freedom; code keeps only what reads as a fresh
 * question. Empty on abstain, transport error, or when both arms fail.
 *
 * Two arms, because the question asked is not always safe to show. Measured
 * 2026-09-13 against bonsai-27b at temperature 0, on the Sitting "Not ready
 * for?": asked "What is one specific area…", answered with three areas, the
 * model returned that same question three times over. It does this in prose
 * and in list form alike; it does it again under the retry with the rejection
 * attached; and it does it again when the user message says outright that
 * they named three and to ask about one. The question line is what provokes
 * it — the model reads its terms as unmet and re-issues it. Given the same
 * answer with no question line, the same model asks about what was written.
 * So the second arm drops the question and keeps the answer. The re-ask check
 * runs on both arms.
 */
export async function composeFollowUps(
  cfg: BonsaiConfig,
  question: string,
  answer: string,
  earlier: SectionText[],
  asked: string[],
  target: string,
  voice: Voice,
): Promise<string[]> {
  const system = followUpSystem(voice);
  const about = (target === 'me' ? '' : `About: ${target}\n\n`) + threadSoFar(earlier);
  // The question being answered is always part of the set, whatever else the
  // caller found: it is the one the model is most likely to re-issue.
  const check = (obj: unknown) => checkFollowUps(obj, answer, [question, ...asked]);
  const withQuestion = `${about}Question asked: ${question}\n\nAnswer:\n${answer}`;
  const first = await runJob(cfg, 'follow-up', system, withQuestion, check);
  if (first.kind === 'ok') return first.value;
  // An abstain is the model saying it has nothing to ask. That is a legal
  // answer and the second arm must not go around it.
  if (first.kind === 'abstain' || first.late) return [];
  const answerOnly = `${about}Answer:\n${answer}`;
  return valueOrNull(await runJob(cfg, 'follow-up', system, answerOnly, check)) ?? [];
}

/**
 * Pure: the questions and answers that led to the answer being followed, root
 * first. Without them the model read each answer cold, and a third answer in
 * a thread read like a first one (2026-09-28).
 */
function threadSoFar(earlier: SectionText[]): string {
  if (earlier.length === 0) return '';
  return `Earlier in this thread:\n\n${earlier.map((s) => `Question: ${s.question}\nAnswer:\n${s.answer}\n\n`).join('')}`;
}

// ---------------------------------------------------------------------------
// Revisit

/** A question composed for a Revisit, and the return date the Lens may ask for. */
export interface RevisitCandidate {
  question: string;
  /** Days from today, when the question ended with `(due +Nd)`. */
  dueDays?: number;
}

const DUE_MARKER = /\s*\(\s*due\s*\+(\d+)\s*d\s*\)\s*(\?)?\s*$/i;

/**
 * Pure: split a trailing `(due +Nd)` marker off a question. The learning
 * Lens asks bonsai to end an expedition question with it; the marker is not
 * part of the question the owner reads. A `?` after the marker is kept as
 * the question's own.
 */
export function splitDue(raw: string): RevisitCandidate {
  const m = DUE_MARKER.exec(raw);
  if (!m) return { question: raw.trim() };
  let question = raw.slice(0, m.index).trim();
  if (m[2] && !question.endsWith('?')) question += '?';
  return { question, dueDays: Number(m[1]) };
}

/**
 * Pure: the Follow-up checks, applied to Revisit output. Each candidate is
 * split off its due marker first, so the marker never fails the `?` test and
 * never reaches the owner, and the candidate carries its `dueDays` through the
 * checks rather than being matched back up to it afterwards.
 *
 * `asked` is what the owner has already been asked about this block. A
 * Sitting block is almost always the first paragraph of an answer, so it
 * already has at least one question hanging on it; without this set a
 * Revisit could hand that same question back days later.
 */
export function checkRevisit(obj: unknown, paragraph: string, asked: string[]): Verdict<RevisitCandidate[]> {
  const questions = questionsIn(obj);
  if (questions.kind !== 'ok') return questions;
  const candidates = questions.value.map(splitDue);
  return keptOrWhyNot(keepQuestions(candidates, (c) => c.question, paragraph, asked));
}

/**
 * Compose up to three questions from a paragraph the person wrote before,
 * best first. Same checks as a Follow-up, its own prompt (revisitSystem):
 * the paragraph is the context, the framing says when and where it was written (`in 2021, in
 * "Koramangala", for Branch Magazine`), and the Well's Lens, when it has one,
 * is appended to the system prompt verbatim. Empty on abstain, transport
 * error, or when the retry also fails.
 *
 * The question a Sitting block answered is NOT put in the framing, on
 * purpose. Measured 2026-09-16 on real Sittings: shown it, bonsai composes
 * very nearly the same three questions the Follow-up already offered the day
 * the answer was written, so the Revisit stops being a second look and
 * becomes a repeat. It goes into `asked` instead, where it rules out the
 * repeat without flattening the question.
 *
 * With `framing` null the owner was told that the paragraph alone is sent.
 * Then "asked before" is a check on this side only: the reason for a second
 * try names the question that was asked, and that one was not on the page.
 */
export async function composeRevisit(
  cfg: BonsaiConfig,
  paragraph: string,
  framing: string | null,
  asked: string[],
  voice: Voice,
): Promise<RevisitCandidate[]> {
  const system = revisitSystem(voice, framing !== null);
  const user = `Something they wrote${framing === null ? '' : ` ${framing}`}:\n\n${paragraph}`;
  const check = (obj: unknown): Verdict<RevisitCandidate[]> => {
    const verdict = checkRevisit(obj, paragraph, asked);
    if (framing !== null || verdict.kind !== 'invalid') return verdict;
    const unasked = checkRevisit(obj, paragraph, []);
    return unasked.kind === 'invalid' ? unasked : { kind: 'invalid', reason: 'ask something else' };
  };
  return valueOrNull(await runJob(cfg, 'revisit', system, user, check)) ?? [];
}

/**
 * The Revisit's own prompt. It borrowed the Follow-up's until 2026-09-28,
 * which told the model it was shown a question and its answer; it is shown a
 * paragraph and when it was written. The Stance and the craft Lens are the owner's.
 */
const WHEN_AND_WHERE = ', and when and where they wrote it';
export const REVISIT_TASK = `A person keeps a notebook so their own words become material for their writing. You are shown ONE paragraph they wrote${WHEN_AND_WHERE}. Compose the question an interviewer would ask them about it next.

Reply with a JSON object and nothing else:
{"questions": ["...", "...", "..."]}

Give up to three candidate questions, best first. Each one:
- is a single question, ending with "?", in plain words, under 25 words;
- asks for something only this person can answer and that you cannot guess from the paragraph;
- reaches for something concrete: a specific time this happened, a real example, a choice they made, a contrast between two things they named, or a consequence they have not stated;
- may use their own terms, but never hands the paragraph back to them as a question;
- does not refer to the paragraph as writing ("you wrote", "in this paragraph", "back then").
Do not explain. Do not praise the paragraph.`;

// ---------------------------------------------------------------------------
// Invitation

/**
 * The other composer. A Revisit interviews the old paragraph: its whole list
 * of where-to-look aims backward, INTO the text. That is right when the owner
 * went and pointed at the paragraph, and wrong when the draw handed them one,
 * because 99% of what the draw can reach is years old. Measured 2026-09-17
 * over the real corpus: 989 of 999 drawable blocks came from finished Pieces,
 * 609 of them from 2020 or earlier. The owner's verdict on drawn Revisits:
 * "a lot of them are older or produce questions less contextual to who i am
 * rn, some of them are good."
 *
 * So the old paragraph becomes a SEED and the question aims at the present.
 * The five qualities below are `.bin/curation/PROMPT-RUBRIC.md`, which scores
 * the composed entries already in the Bank — and one of those, `^c258`, drew
 * the longest engagement in the vault's life.
 *
 * The framing line is deliberately NOT sent. A Revisit needs it ("in 2021, in
 * 'Koramangala'") or the model asks about the literal words in front of it.
 * An Invitation must not have it: telling the model the paragraph is from 2021
 * is an invitation to ask about 2021, which is the whole defect being fixed.
 *
 * Measured live against bonsai-2-27b, 2026-09-17, both arms over the same real
 * corpus blocks (`scripts/probe-invitation.ts`). Given a bullet list about
 * exporting a Mapbox PNG and georeferencing it in QGIS:
 *
 *   REVISIT     "What specific data layer did you align the PNG against in QGIS?"
 *   INVITATION  "What does it cost to make a thing fit the map it was never
 *                drawn for?"
 *
 * And given a bare cross-reference line — one markdown link, no prose — the
 * Revisit asked three questions about the logistics of writing a follow-up
 * piece, while the Invitation asked what it costs to keep a practice alive
 * once the people who started it are gone. The Invitation degrades far more
 * gracefully on furniture, because it was never reading the words for facts.
 */
export const INVITATION_TASK = `A person keeps a notebook so their own words become material for their writing. You are shown ONE paragraph they wrote some time ago. Do not ask them about that paragraph. Find the concern under it and turn it into an invitation they can answer from their life NOW.

Reply with a JSON object and nothing else:
{"questions": ["...", "...", "..."]}

Give up to three invitations, best first. Each one:
- is a single question, ending with "?", in plain words, under 25 words;
- carries a distinctive focus: one particular relationship or tension to explore, not a subject heading;
- opens something that can be sustained — a pull in two directions, a cost, a thing that is both true and not;
- is open to many readings, so they could answer it from work, from a room, from a person, from a habit;
- leaves the form free: it could be answered as a story, an argument, a list, or a poem;
- is about their present, not about the paragraph, not about the past, not about writing;
- never quotes or paraphrases the paragraph, and never names what it was about if that would only send them back to it.

Do not explain. Do not praise. Do not refer to the paragraph, to what they wrote, or to when they wrote it.`;

/**
 * Compose up to three Invitations from a paragraph the owner wrote before.
 *
 * Same checks as the Follow-up, and they are the right ones here: a candidate
 * that hands the paragraph back is exactly what this job must not produce, and
 * "you said" / "your answer" is a reference to the very thing it is supposed
 * to leave behind.
 */
export async function composeInvitation(
  cfg: BonsaiConfig,
  paragraph: string,
  asked: string[],
  lens: string,
): Promise<RevisitCandidate[]> {
  const system = invitationSystem(lens);
  const user = `Something they wrote some time ago:\n\n${paragraph}`;
  return valueOrNull(await runJob(cfg, 'invitation', system, user, (obj) => checkRevisit(obj, paragraph, asked))) ?? [];
}

// ---------------------------------------------------------------------------
// Graduation: a summary to name a Piece by, and headings to offer it
//
// Neither job writes anything. The summary is shown beside the title field and
// thrown away; a suggested heading reaches the Piece only if the owner picks it
// (CONTEXT.md, "Graduation"). So the checks guard the shape and nothing else,
// and a failure costs the owner a suggestion, never a Piece.

/** A section as the model reads it: the question, and the owner's answer. */
export interface SectionText {
  question: string;
  answer: string;
}

const MAX_SUMMARY_LINES = 3;
const MAX_HEADING_WORDS = 8;

export const SUMMARY_SYSTEM = `A person answered questions in their notebook, and is about to turn the answers into a piece of writing. They need to name it. You are shown the questions and what they wrote.

Say what they wrote about, in at most three short lines, so they can see it at a glance while choosing a title. Use their own words and images where you can. Do not add anything they did not write, do not advise, and do not propose a title.

Reply with JSON only: {"lines": ["...", "..."]}`;

export const HEADINGS_SYSTEM = `A person answered questions in their notebook, and is turning the answers into a piece of writing. Each answer becomes one section. You are shown the sections in order.

Give each section a short heading, two to six words, naming what the writing in it is about. Use their own words where you can. Not a question, and no heading marks.

Reply with JSON only: {"headings": ["...", "..."]}, one per section, in order.`;

function sectionsText(sections: SectionText[]): string {
  return sections.map((s, i) => `Section ${i + 1}\nQuestion: ${s.question}\nAnswer:\n${s.answer}`).join('\n\n');
}

function stringList(obj: unknown, key: string): string[] | null {
  const list = typeof obj === 'object' && obj !== null ? (obj as Record<string, unknown>)[key] : undefined;
  return Array.isArray(list) && list.every((x) => typeof x === 'string') ? list : null;
}

/**
 * Pure: up to three lines. A summary is shown and thrown away, so a reply
 * that runs long is cut to size, never refused: refusing it cost the owner the
 * whole summary, and a thread with follow-ups draws the longer lines.
 */
export function checkSummary(obj: unknown): Verdict<string[]> {
  const lines = stringList(obj, 'lines')?.map((l) => l.trim()).filter(Boolean);
  if (!lines) return { kind: 'invalid', reason: 'expected {"lines": [string]}' };
  if (lines.length === 0) return { kind: 'invalid', reason: 'give at least one line' };
  return { kind: 'ok', value: lines.slice(0, MAX_SUMMARY_LINES) };
}

/** Pure: exactly one heading per section, each a short single line. A leading `#` is taken off. */
export function checkHeadings(obj: unknown, count: number): Verdict<string[]> {
  const raw = stringList(obj, 'headings');
  if (!raw) return { kind: 'invalid', reason: 'expected {"headings": [string]}' };
  if (raw.length !== count) return { kind: 'invalid', reason: `give exactly ${count} headings, one per section` };
  if (raw.some((h) => h.includes('\n'))) return { kind: 'invalid', reason: 'each heading is one line' };
  const headings = raw.map((h) => h.replace(/^#+\s*/, '').trim());
  if (headings.some((h) => !h)) return { kind: 'invalid', reason: 'no heading may be empty' };
  if (headings.some((h) => wordCount(h) > MAX_HEADING_WORDS)) return { kind: 'invalid', reason: `keep each heading under ${MAX_HEADING_WORDS} words` };
  return { kind: 'ok', value: headings };
}

/** Up to three lines on what a thread is about. Empty when the model declines or fails. */
export async function summarizeThread(cfg: BonsaiConfig, sections: SectionText[]): Promise<string[]> {
  return valueOrNull(await runJob(cfg, 'summary', SUMMARY_SYSTEM, sectionsText(sections), checkSummary)) ?? [];
}

/** One heading per section, in order. Empty when the model declines or fails. */
export async function suggestHeadings(cfg: BonsaiConfig, sections: SectionText[]): Promise<string[]> {
  const check = (obj: unknown) => checkHeadings(obj, sections.length);
  return valueOrNull(await runJob(cfg, 'headings', HEADINGS_SYSTEM, sectionsText(sections), check)) ?? [];
}
