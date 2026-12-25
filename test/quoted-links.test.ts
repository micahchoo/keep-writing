// Links in words that are copied to another note: each leads where it led.

import { expect, test } from 'bun:test';
import type { TFile } from 'obsidian';
import { withoutIds } from '../src/blocks';
import { quotedIn } from '../src/quoted-links';
import { holdsPassage } from '../src/read-again';
import { fakeVault } from './fake-vault';

const FROM = 'Days/2025/old.md';
const INTO = 'Days/2026/new.md';

function quote(text: string): string {
  const v = fakeVault({ [FROM]: 'x\n', [INTO]: 'x\n', 'Days/2025/twin.md': 'x\n', 'Days/2026/twin.md': 'x\n', 'Notes/far.md': 'x\n' });
  const picture = (path: string): TFile => ({ path, extension: 'png', basename: 'well' }) as TFile;
  const [old, now] = [picture('Days/2025/well.png'), picture('Days/2026/well.png')];
  // As Obsidian does it: from the folder of the note that the link is in, and else the only one of that name.
  v.app.metadataCache.getFirstLinkpathDest = (link: string, source: string) => {
    const dir = source.slice(0, source.lastIndexOf('/'));
    const at = link.startsWith('.') ? new URL(link, `file:///${dir}/`).pathname.slice(1) : `${dir}/${link}`;
    return [old, now].find((p) => p.path === at) ?? v.file(`${at}.md`) ?? v.file(`${link}.md`) ?? (link === 'far' ? v.file('Notes/far.md') : null);
  };
  const file = (path: string): TFile => Object.assign(v.file(path), { extension: 'md' });
  for (const p of ['Days/2025/twin.md', 'Notes/far.md']) file(p);
  return quotedIn(v.app, text, file(FROM), file(INTO));
}

test.each([
  ['![[well.png]]', '![[Days/2025/well.png]]'],
  ['![[./well.png|200]]', '![[Days/2025/well.png|200]]'],
  ['![a](well.png)', '![a](Days/2025/well.png)'],
  ['[[twin]] [[twin#^x|t]]', '[[Days/2025/twin]] [[Days/2025/twin#^x|t]]'],
  ['[t](twin.md)', '[t](Days/2025/twin.md)'],
  ['[y](#Heading) [[#^own1]]', '[y](Days/2025/old.md#Heading) [[Days/2025/old#^own1]]'],
  ['[[far]] [[Notes/far]] [[nowhere]] [w](https://e.org/a.png)', '[[far]] [[Notes/far]] [[nowhere]] [w](https://e.org/a.png)'],
  ['`[[twin]]`', '`[[twin]]`'],
  ...['$[[twin]]$', 'so $a = [[twin]] + b$ end', '$$x = [[twin]]$$', '$$\n[[twin]]\n$$', '%%[[twin]]%%', 'a %%b\n[[twin]] c%% d', '%%\n[[twin]]\n%%', '\\[[twin]]', '\\[t](twin.md)', '%%[t](twin.md)%%'].map((same): [string, string] => [same, same]),
  ['It cost $5 and [[twin]] $6', 'It cost $5 and [[Days/2025/twin]] $6'],
  ['100%% [[twin]]', '100%% [[Days/2025/twin]]'],
  ['\\\\[[twin]]', '\\\\[[Days/2025/twin]]'],
])('%s', (text, want) => { expect(quote(text)).toBe(want); });

test('ids go, and what only looks like one stays: a power, and a line of code or of a formula', () => {
  expect(withoutIds('The field is 10 m ^2\n\nThe well. ^abc123')).toBe('The field is 10 m ^2\n\nThe well.');
  expect(withoutIds('$$\nx ^n1\n\n$$\n\n```\na ^b1\n\n```\n\nEnd. ^b1')).toBe('$$\nx ^n1\n\n$$\n\n```\na ^b1\n\n```\n\nEnd.');
  const note = '- one\n\n      deep ^b1\n\nMore. ^x1\n';
  expect(holdsPassage(note, withoutIds('      deep ^b1'))).toBe(true);
});
