// Graduations and take-backs of one daily note: each after the one before it has ended.
//
// A graduation looks again when its note was changed meanwhile, and could not tell another program from a second act of
// ours: it took words out that a take-back was putting in, and that take-back then put their Piece in the trash
// (6 of 16, 2026-12-24).
//
// Only in one note, for only there can they cross. One line for all notes let a write that never ended hold up every
// graduation until a restart. In that one note the next act refuses, for the first could still write.

import type { TFile } from 'obsidian';
import { Refused } from './refusal';

/** Longer than an act takes in a large vault. The next one can be pressed again. */
const WAIT_MS = 10_000;

export class OneByOne {
  private readonly under: { note: TFile; ended: Promise<void> }[] = [];

  constructor(private readonly waitMs = WAIT_MS) {}

  async run<T>(note: TFile, act: () => Promise<T>): Promise<T> {
    const until = Date.now() + this.waitMs;
    // Several can wait for the same one, and only the first of them finds the note free. A rename keeps the object; a
    // sync that deletes a note and writes it again makes another with the same path.
    for (let before; (before = this.under.find((u) => u.note === note || u.note.path === note.path));) {
      let timer = 0;
      const isLate = await Promise.race([
        before.ended.then(() => false),
        new Promise<boolean>((resolve) => { timer = window.setTimeout(() => { resolve(true); }, Math.max(0, until - Date.now())); }),
      ]);
      window.clearTimeout(timer);
      if (isLate) throw new Refused(`A graduation in ${note.basename} is still under way, so nothing was done. Try again in a moment. When it does not end, restart Obsidian.`);
    }
    let end = (): void => {};
    const mine = { note, ended: new Promise<void>((resolve) => { end = resolve; }) };
    this.under.push(mine);
    try {
      return await act();
    } finally {
      this.under.splice(this.under.indexOf(mine), 1);
      end();
    }
  }
}

export const oneByOne = new OneByOne();
