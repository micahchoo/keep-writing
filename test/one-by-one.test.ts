// Graduations and take-backs: in one note one after the other, in two notes each by itself.

import { expect, test } from 'bun:test';
import type { TFile } from 'obsidian';
import { OneByOne } from '../src/one-by-one';

const note = (path: string): TFile => ({ path, basename: path }) as TFile;
const never = (): Promise<string> => new Promise(() => {});

test('one that never ends holds up no other note', async () => {
  const acts = new OneByOne(20);
  void acts.run(note('a'), never);
  expect(await acts.run(note('b'), async () => 'done')).toBe('done');
});

test('in the same note the next one refuses after a while and does nothing, also under another name or object', async () => {
  const acts = new OneByOne(20);
  const first = note('a');
  void acts.run(first, never);
  let did = false;
  const act = async (): Promise<void> => { did = true; };
  await expect(acts.run(note('a'), act)).rejects.toThrow(/still under way/);
  first.path = 'b';
  await expect(acts.run(first, act)).rejects.toThrow(/still under way/);
  expect(did).toBe(false);
});

test('in the same note three at once go one after the other, also when one fails', async () => {
  const acts = new OneByOne(1000);
  const log: string[] = [];
  const act = (name: string) => async (): Promise<void> => {
    log.push(`${name}+`);
    await new Promise((r) => setTimeout(r, 5));
    log.push(`${name}-`);
    if (name === 'a') throw new Error('no');
  };
  await Promise.allSettled(['a', 'b', 'c'].map((n) => acts.run(note('x'), act(n))));
  expect(log).toEqual(['a+', 'a-', 'b+', 'b-', 'c+', 'c-']);
});
