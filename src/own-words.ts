// The words of a note as they are read on a page of ours: in the owner's own order, with what is quoted, a heading, code and
// the name of a picture each told apart. What is in a comment is not shown.
//
// Text only. Obsidian's own renderer would load pictures from the web, and run the code of other plugins, for each of three
// hundred answers.
//
// Pure: Markdown in, blocks out.

import { withoutIds } from './blocks';
import { markdownLines } from './markdown-lines';
import { COMMENT, pageOf } from './read-again';

export interface Shown {
  is: 'words' | 'quote' | 'heading' | 'code' | 'picture';
  text: string;
}

const EMBED = /!\[\[([^\]|#]*)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]|!\[([^\]]*)\]\(([^)]*)\)/g;
const RULE = /^\s*(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/;

/** Stands for a line of code while the comments are looked for. No text uses the character. */
const HELD = '\ue000';

/**
 * Pure: the text without its comments. What a comment is, read-again.ts says for all pages. Here it is asked of a whole answer
 * and not of a paragraph, so two things come to it: signs in a block of code are left as they are, and a block of a comment that was never closed goes on to the end, as in Obsidian. A pair
 * that stands in two paragraphs hides what is between, which Obsidian's reading view does not do: somebody who wrote both
 * signs meant to.
 */
export function withoutComments(markdown: string): string {
  const code: string[] = [];
  let isHidden = false;
  const lines = markdownLines(markdown).map(({ line, verbatim, open }) => {
    isHidden = open && (isHidden || verbatim === 'comment' || (verbatim === 'html' && /^[\s>]*<!--/.test(line)));
    if (isHidden) return '';
    // Set aside, so that signs in it open nothing.
    return verbatim === 'fence' || verbatim === 'indented' ? `${HELD}${code.push(line) - 1}` : line;
  });
  return lines.join('\n')
    .replace(COMMENT, '')
    .replace(new RegExp(`${HELD}(\\d+)`, 'g'), (_, n: string) => code[Number(n)] ?? '');
}

/** Pure: what is shown of a stretch of a note. */
export function shownOf(markdown: string): Shown[] {
  const out: Shown[] = [];
  let lines: string[] = [];
  let is: Shown['is'] | null = null;
  const end = (): void => {
    const text = lines.join('\n');
    const kind = is;
    lines = [];
    is = null;
    if (!kind) return;
    if (kind === 'code') {
      const bare = text.replace(/^\s*(?:`{3,}|~{3,}).*\n?/, '').replace(/\n?\s*(?:`{3,}|~{3,})\s*$/, '');
      if (bare.trim()) out.push({ is: kind, text: bare });
      return;
    }
    const pictures: Shown[] = [];
    const words = text.replace(EMBED, (_, path: string | undefined, alt: string | undefined, address: string | undefined) => {
      const name = (path ?? (alt || address) ?? '').split('/').at(-1)?.trim();
      if (name) pictures.push({ is: 'picture', text: name });
      return '';
    });
    out.push(...pageOf(words).map((t): Shown => ({ is: kind, text: t })), ...pictures);
  };
  for (const { line, verbatim, level, under } of markdownLines(withoutComments(withoutIds(markdown.replace(/\r/g, ''))))) {
    const kind: Shown['is'] | null = verbatim === 'fence' ? 'code' : level ? 'heading' : /^ {0,3}>/.test(line) ? 'quote' : !line.trim() || (RULE.test(line) && !verbatim) || under ? null : 'words';
    if (kind !== is || kind === 'heading') end();
    if (!kind) continue;
    is = kind;
    lines.push(kind === 'quote' ? line.replace(/^(?:\s*>)+\s?/, '').replace(/^\[![^\]]+\][+-]?\s*/, '') : kind === 'heading' ? line.replace(/^\s*#{1,6}(?:\s+|$)/, '').replace(/\s+#+\s*$/, '') : line);
  }
  end();
  return out;
}

/** Pure: a question as it is shown. It is known by all that stands in its line, and a comment in it is for nobody. */
export const questionShown = (question: string): string => question.replace(COMMENT, '').replace(/\s+/g, ' ').trim() || 'A question in a comment';

/** Pure: how many words these are. */
export const countOf = (shown: Shown[]): number => shown.reduce((n, { text }) => n + (text.match(/\S+/g)?.length ?? 0), 0);
