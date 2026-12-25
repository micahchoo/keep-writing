// What reads as a question that somebody asked themselves, in one paragraph or one item of a list.
//
// It cannot be known from the words alone who was asked. So this looks for what says that it was somebody else, or nobody:
// a quotation, a speaker, a request, an answer right behind it, a phrase that only sounds like a question. The rest is
// offered, and a person decides. What is refused here for nothing is lost without a word, so a rule has to be a plain sign
// and no guess. It knows more of these signs in English than in any other language.
//
// Pure: Markdown of one block in, questions out, without the signs of Markdown.

import { parseBankLine } from './bank';
import { pageOf } from './read-again';

const MARKS = '?？؟፧⁇⁈⁉‽';
const MARK = new RegExp(`[${MARKS}]`, 'g');
/** The end of a question. In Greek the mark is the semicolon, behind a Greek letter. */
const ASKED = new RegExp(`(?:(\\p{Script=Greek})[;\\u037e]|[${MARKS}])[${MARKS}!！…]*`, 'gu');
/** A mark that asks nothing where it stands. It waits among characters that no text uses. */
const HIDDEN = 0xf0a0;
const hide = (text: string): string => text.replace(MARK, (m) => String.fromCharCode(HIDDEN + MARKS.indexOf(m)));
const shown = (text: string): string => text.replace(/[\uf0a0-\uf0a9]/g, (c) => MARKS.charAt(c.charCodeAt(0) - HIDDEN));

/** Code, formulas, comments, links and what stands in brackets. Each ends in the line it began in, or soon. */
const NOT_WORDS = [/`[^`\n]*`/g, /\$[^$\n]+\$/g, /%%[\s\S]*?%%/g, /<!--[\s\S]*?-->/g, /<[a-z/][^<>\n]*>/gi, /!?\[\[[^\][\n]*\]\]/g, /!?\[[^\][\n]*\]\([^()\n]*\)/g, /\b[a-z][a-z+.-]*:\/\/[^\s)\]]+|\bwww\.[^\s)\]]+/gi];
const ASIDE = [/\([^()\n]*\)/g, /（[^（）\n]*）/g, /“[^“”]*”/g, /„[^„“”]*[“”]/g, /«[^«»]*»/g, /»[^«»]*«/g, /「[^「」]*」/g, /『[^『』]*』/g, /"[^"\n]*"/g, /(?:^|[\s,:])'[^'\n]*'(?=$|[\s.,;:!?)])/gm, /(?:^|[\s,:])‘[^‘\n]*?[?.!,]’/gm];

const LEAST_WORDS = 3;
/** Where words are not set apart by spaces, their signs are counted. */
const LEAST_SIGNS = 5;
const MOST_LENGTH = 240;
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/gu;

/** A dot after one of these ends no sentence, and neither does one after a single letter. */
const SHORT = /(?:^|[\s(])(?:mrs?|ms|dr|prof|st|vs|etc|approx|ca|bzw|usw|sr|sra|mme|no|\p{L}(?:\.\p{L})*)\.$/iu;

/** Phrases that ask nothing, or that ask how somebody is. Compared without signs. */
const SAID_FOR_EFFECT = new Set([
  'who cares', 'who knows', 'who am i kidding', 'who asked you', 'why not', 'why bother', 'and why not', 'so what', 'so what now', 'now what', 'what now', 'what else', 'what else is new', 'what the hell', 'what the fuck', 'what the heck', 'what for',
  'how come', 'how about that', 'how hard can it be', 'how cool is that', 'what could go wrong', 'what could possibly go wrong', 'whats not to like', 'you know what', 'guess what', 'know what i mean', 'you know what i mean', 'get it', 'see what i mean', 'is that so', 'is it just me', 'can you believe it', 'can you imagine', 'are you kidding me', 'are you serious',
  'how are you', 'how are you doing', 'how are things', 'how is it going', 'hows it going', 'how do you do', 'whats up', 'what is up', 'what time is it', 'what day is it', 'was solls', 'na und', 'wie geht es dir', 'wie gehts dir', 'wie geht es ihnen', 'ça va bien', 'comment ça va', 'comment allez vous', 'qué más da', 'cómo estás', 'qué tal estás', 'come stai', 'como você está',
  'who would have thought', 'who would have guessed', 'where are you', 'when are you coming', 'to be or not to be', 'what a day', 'verdad que sí', 'why yes of course',
]);
/** "How cute is this dog?", "Isn't that typical?", "Guess who was there?" */
const EXCLAIMED = /^(?:how\s+\p{L}+\s+(?:is|was|are|were)\s+(?:this|that|these|those|it)(?![\p{L}])|isn[’']?t\s+(?:it|that|this|he|she)(?![\p{L}])|guess\s+(?:who|what|where|how)(?![\p{L}])|why,)/iu;

/** At the end: "It was cold, right?" */
const TAG = /[,，]\s*(?:right|no|yes|yeah|ok|okay|eh|huh|innit|really|correct|true|hm+|(?:is|was|do|does|did|has|had|have|are|were|ca|wo|would|could|should|ai)n[’']?t\s+(?:it|he|she|they|we|you|i|that|there)|(?:is|was|do|does|did|has|had|have|are|were|can|will|would|could)\s+(?:it|he|she|they|we|you|i)|oder|nicht|nicht wahr|ne|gell|non|n[’']est-ce pas|hein|verdad|cierto|vero|não|né|да|правда|ना|है ना)\s*$/iu;

const PERSON = String.raw`(?:she|he|they|mum|mom|dad|mama|papa|mother|father|(?:my|our|the|his|her) \p{L}+|\p{Lu}\p{L}+)`;
/** "Tom asked me why", but not "I asked myself why". */
const SAID_BY = new RegExp(String.raw`(?:^|[\s,.])(?!I\s)${PERSON}\s+(?:asked|asks|said|says|wrote|writes|texted|replied|wanted to know|wondered aloud|fragte|fragt|sagte|dijo|preguntó|demanda|a demandé)(?![\p{L}])`, 'u');
const ASKED_ANOTHER = /(?:^|\s)I\s+(?:asked|told|texted|wrote|called|emailed)\s+(?!myself|for|about|why|what|if|it\b)/;
/** "Anna: where were you?" is one who speaks. "Thought on the bus:" is not. */
const SPEAKER = /^\p{Lu}[\p{L}.’'-]*(?:\s\p{Lu}[\p{L}.’'-]*)?$/u;
const NO_SPEAKER = /^(?:question|questions|thought|thoughts|note|idea|ideas|today|later|also|me|myself|morning|evening|night|noon|afternoon|big question|prompt|q|p\.?s\.?|frage|gedanke|heute|pregunta|hoy|idée|fragen|dream|work|home|mood|reflection|journal|self|wondering|wonder)$/i;
/** "The guest asks:", "The teacher:", "Exam prep:" */
const ANOTHERS_LABEL = /(?:^|\s)(?:asks?|asked|says?|said|wrote|texted|exam|quiz|homework|interview|title|book|film|song|fragt|sagt|dice|pregunta)(?![\p{L}])|^(?:the|my|our)\s(?!(?:\p{L}+\s)?(?:question|thing|problem|point|thought|worry|fear|truth)s?$)\p{L}+$/iu;
const FOR_ANOTHER = /^(?:ask|tell|for|to|call|email|text|remind|todo|to-do|find out|need to|check|look up|frag|preguntar a)(?=\s|$)/i;

const REQUEST = /^(?:(?:hey|hi|ok|so|and|please|also)[\s,]+)*(?:(?:can|could|will|would|won[’']?t|did|do|have|are)\s+(?:you|we\s+(?:move|meet|talk|call|reschedule|speak))|mind if|kannst du|könntest du|können sie|könnten sie|puedes|podrías|peux-tu|pouvez-vous|pourriez-vous|puoi|potresti|você pode)(?![\p{L}])/iu;
const TO_YOU = /(?:^|\s)(?:you|your|yours)(?![\p{L}])/iu;
const WITH_ME = /(?:^|\s)(?:me|my|mine|us|our|i)(?![\p{L}’'])/iu;
const CALLED_BY_NAME = /,\s*\p{Lu}\p{L}+\s*$/u;
const LETTER_TO = /^(?:dear|hi|hello|hey|liebe[rs]?|hallo|querid[oa]|hola|chère?|bonjour|car[oa]|ciao)\s+\p{Lu}\p{L}+\s*[,!]/iu;

const ASKS = /^(?:(?:and|but|so|or|then|again|maybe)\s+)?(?:who|whom|whose|what|which|when|where|why|how|is|am|are|was|were|do|does|did|have|has|had|can|could|will|would|shall|should|may|might|must|if)(?![\p{L}])/iu;
/** An hour, in words that begin like no question: an errand. */
const HOUR = /\d{1,2}(?:[:.]\d{2}|\s?(?:am|pm|uhr|h)(?![\p{L}]))|(?:^|\s)(?:at|um|a las|à)\s\d{1,2}(?=\s*$)/iu;

/** How an answer begins. "No idea" is none. "A friend" and "Car broke down" are English: these two need more than the word. */
const ANSWER = /^(?:[-–—=]*[>→⇒]|(?:yes|yeah|yep|yup|no|nope|nah|because|cause|answer|a(?=\s*:)|ja|nein|doch|weil|sí|no|porque|oui|parce que|car(?=\s(?:je|j[’']|tu|il|elle|on|nous|vous|ils|elles|c[’']|ça|les?|la|mon|ma|mes)(?![\p{L}]))|sì|perché|sim|não|да|нет|потому что|हाँ|नहीं|क्योंकि)(?![\p{L}\p{M}’'])|はい|いいえ|是的|不是|因为|نعم|لا(?=[\s،.])|لأن)/iu;
const NO_ANSWER = /^(?:no|nah|nope)[\s,.]*(?:idea|clue|answer|one\s+knows|sé|lo\s+sé|i\s+(?:do\s+not|don[’']?t)\s+know)/iu;

const wordCount = (text: string): number => (text.match(/[\p{L}\p{M}\p{N}’']+/gu) ?? []).length;
const isLong = (text: string): boolean => {
  const signs = (text.match(UNSPACED) ?? []).length;
  return signs > 0 ? signs >= LEAST_SIGNS : wordCount(text) >= LEAST_WORDS;
};

/** Pure: the words of a question, for telling whether two are the same: without case, spaces and signs. */
export const wordsOfQuestion = (text: string): string => text.normalize('NFC').toLowerCase().replace(/[’']/g, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();

/** Where the sentence that ends at `end` begins. */
function startOf(text: string, from: number, end: number): number {
  let at = from;
  for (const m of text.slice(from, end).matchAll(/[.!…]+["”’)]*(?=\s)|[。！．।॥۔]|\n/g)) {
    const next = from + m.index + m[0].length;
    const rest = text.slice(next, end).trimStart();
    // A line that goes on in small letters is one that was wrapped.
    if (m[0] === '\n' ? /^\p{Ll}/u.test(rest) : /^\p{Ll}/u.test(rest) && /^(?:…|\.{2,})/.test(m[0])) continue;
    if (m[0] === '.' && SHORT.test(text.slice(at, next))) continue;
    at = next;
  }
  const upside = text.lastIndexOf('¿', end);
  return upside >= at ? upside : at;
}

/** Without what stands before the question in its own sentence: a mark, an hour, a label. Null when that says it is another's. */
function bare(sentence: string): string | null {
  let text = sentence.trim().replace(/^(?:\d{1,2}[:.]\d{2}(?:\s*[ap]\.?m\.?)?\s*[-–—:,]?\s*)/iu, '').replace(/^[^\p{L}\p{N}@¿"“„«'‘]+/u, '');
  for (let cut = /[:;：；]\s+|[：；]/.exec(text); cut; cut = /[:;：；]\s+|[：；]/.exec(text)) {
    const before = text.slice(0, cut.index).trim();
    const after = text.slice(cut.index + cut[0].length);
    if (cut[0].startsWith(':') && (FOR_ANOTHER.test(before) || ANOTHERS_LABEL.test(before) || (SPEAKER.test(before) && !NO_SPEAKER.test(before)))) return null;
    if (!isLong(after)) break;
    text = after.trim();
  }
  const dash = /\s[–—-]\s+/.exec(text);
  const tail = dash && text.slice(dash.index + dash[0].length);
  return tail && isLong(tail) && ASKS.test(tail) && !ASKS.test(text) ? tail : text;
}

/** Whether one sentence, without its mark, was said to another or for effect. */
function isNone(said: string): boolean {
  const plain = said.replace(/[!…\s]+$/u, '');
  return SAID_FOR_EFFECT.has(wordsOfQuestion(plain)) || TAG.test(plain) || SAID_BY.test(plain) || ASKED_ANOTHER.test(plain)
    || REQUEST.test(plain) || FOR_ANOTHER.test(plain) || /(?:^|\s)@\p{L}/u.test(plain)
    || (TO_YOU.test(plain) && (WITH_ME.test(plain) || CALLED_BY_NAME.test(plain)))
    || EXCLAIMED.test(plain) || isTitle(plain) || (!ASKS.test(plain) && HOUR.test(plain));
}

/** "Is the Sea Angry": the name of a book. Only where words get capitals for that: a question in English. */
function isTitle(text: string): boolean {
  const more = text.split(/\s+/).slice(1).filter((w) => w.length > 3);
  return ASKS.test(text) && more.length > 1 && more.every((w) => /^\p{Lu}/u.test(w));
}

/** Words for oneself, in the languages that have them apart from the verb. */
const MYSELF = /(?:^|[\s¿(,])(?:i|i[’']\w+|me|my|myself|mine|yourself|ich|mir|mich|mein\p{L}*|je|j[’']\p{L}+|m[’']\p{L}+|moi|mon|ma|mes|yo|mí|mi|mis|conmigo|io|mia|mio|miei|eu|meu|minha|comigo|ik|mij|mijn)(?![\p{L}’'])/iu;
const LATIN = /\p{Script=Latin}/u;
/** A day or an hour that is near: an errand. */
const NEAR = /(?:^|\s)(?:tomorrow|tonight|o[’']clock|(?:mon|tues|wednes|thurs|fri|satur|sun)days?|morgen|mañana|demain|domani)(?![\p{L}])/iu;

/**
 * Pure: whether a question speaks of the one who wrote it, as far as it can be seen. "Do we have eggs?" does not, and
 * neither does "Where did the summer go?": so such a question comes later in a list, and is not left out. In other
 * scripts than the Latin one it is not looked for.
 */
export const isOfMyself = (question: string): boolean => !NEAR.test(question) && (!LATIN.test(question) || MYSELF.test(question));

/** Pure: whether these words answer the question that stands right before them. */
export const isAnswer = (text: string): boolean => ANSWER.test(text.trimStart()) && !NO_ANSWER.test(text.trimStart());

/** Pure: whether a note, or a paragraph, is a letter to somebody. */
export const isLetter = (text: string): boolean => LETTER_TO.test(text.trimStart());

/** Pure: the questions to oneself in one paragraph or item, in order. `below` is what stands under it: an answer can. */
export function ownQuestionsIn(markdown: string, below = ''): string[] {
  MARK.lastIndex = 0;
  if (!MARK.test(markdown) && !/\p{Script=Greek}[;\u037e]/u.test(markdown)) return [];
  if (isLetter(markdown)) return [];
  // The name of who said it, on a line of its own. Or a line of a dialogue.
  if (/\n\s*[-–—~]\s*\p{Lu}[^\n]*$/u.test(markdown.trimEnd()) || /^\s*[—–]\s/.test(markdown)) return [];
  const item = markdown.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '');
  let text = pageOf(NOT_WORDS.reduce((t, what) => t.replace(what, hide), item)).join('\n');
  text = ASIDE.reduce((t, what) => t.replace(what, hide), text);
  const out: string[] = [];
  let from = 0;
  for (const m of text.matchAll(ASKED)) {
    const letter = m[1]?.length ?? 0;
    const mark = m[0].slice(letter);
    const at = m.index + letter;
    const end = at + mark.length;
    const next = text.slice(end);
    // Inside a word or a number it is no mark: 3?4.
    if (/^[\p{L}\p{N}]/u.test(next) && !/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(next) && !UNSPACED.test(text.charAt(at - 1))) continue;
    UNSPACED.lastIndex = 0;
    const start = startOf(text, from, at);
    // "Watched Who Wants to Be a Millionaire? with Dad": the sentence goes on. One who writes all in small letters is not meant.
    if (/^[ \t]+\p{Ll}/u.test(next) && /^[^\p{L}]*\p{Lu}/u.test(text.slice(start, end))) continue;
    from = end;
    const said = bare(text.slice(start, at));
    if (said === null || !isLong(said) || isNone(said) || isAnswer(next.trim() ? next : below)) continue;
    // Alone on its line, and the next line goes on with something else: that is what came to mind.
    const lineEnd = /^[ \t]*\n\s*(\S[^\n]*)/.exec(next)?.[1];
    if (lineEnd !== undefined && !/[?？؟]/.test(lineEnd) && !NO_ANSWER.test(lineEnd) && /(?:^|\n)\s*$/.test(text.slice(0, start))) continue;
    const question = shown(`${said}${/\s$/.test(text.slice(start, at)) ? ' ' : ''}${mark}`).replace(/\s+/g, ' ').trim();
    // A line of a bank gives these very words back, or it would be another question there.
    if (question.length <= MOST_LENGTH && parseBankLine(question).text === question) out.push(question);
  }
  return out;
}
