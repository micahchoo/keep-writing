// The Closing: the two moves at the end of a Sitting. Both are Bank entries
// carried into the Sitting by `Templates/Sitting.md`, under their own heading,
// so they sit at the end of the note and nothing has to draw them.
//
// Open door — "what did we not touch today?" — is an ordinary question with an
// ordinary answer; what is volunteered is the best material a Sitting gets,
// and nothing more has to happen to it. Code does not know it exists.
//
// Bookmark — "where should we pick up?" — is the one whose answer does
// something: it is left as the place to return to (place.ts), so the next
// Sitting can open at the owner's own edge. `#role/bookmark` on the entry is
// what says so. It needs no other note: until 0.10.0 it was written as `next`
// on `me` or the Sitting's Target, and with neither it was silently lost.
//
// This lived inside `markAnswered` until 2026-09-16, which is why asks.ts —
// a callout parser — imported the Bank and the Target.

import type { App, TFile } from 'obsidian';
import { questionAt } from './bank';
import { NOT_THERE, leavePlace } from './place';
import type { Place } from './place';
import type { Ref } from './refs';
import { Refused } from './refusal';

/**
 * Run whatever Closing move an answered source calls for. `source` is what the
 * Ask cited; `answer` is the block just marked done. Returns the role the entry
 * declared, or null when the source was an ordinary Bank question or a
 * paragraph, and the place a Bookmark left. Refuses, with the reason, when a Bookmark's place cannot be left.
 *
 * The role is declared on the entry, never by the file it sits in, so a closing
 * move is legal in any Bank note.
 */
export async function runClosing(
  app: App,
  sitting: TFile,
  source: Ref,
  answer: Ref,
  bankFolder: string,
): Promise<{ role: string | null; place: Place | null }> {
  const question = await questionAt(app, source, sitting.path, bankFolder);
  const role = question?.role ?? null;
  if (role === 'bookmark') {
    const text = await app.vault.read(sitting);
    const line = text.split('\n').findIndex((l) => l.trimEnd().endsWith(` ^${answer.blockId ?? ''}`));
    if (line < 0) throw new Refused(NOT_THERE);
    return { role, place: await leavePlace(app, sitting, text, line, null) };
  }
  return { role, place: null };
}
