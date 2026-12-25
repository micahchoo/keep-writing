// The links in words that are copied from one note to another: each leads where it led in the note the words are from.
//
// Obsidian reads `../`, `./` and a bare name from the folder of the note a link stands in, so a picture beside an old note
// was not found from today's, or was another picture with the same name (2026-12-24).

import type { App, TFile } from 'obsidian';
import { rewriteBodyLinks } from './link-text';
import { refOf } from './refs';

/** The text of `from` as it has to stand in `into`. A link that leads to the same place as it is stays as it is written. */
export function quotedIn(app: App, text: string, from: TFile, into: TFile): string {
  if (from.path === into.path) return text;
  const { metadataCache } = app;
  return rewriteBodyLinks(text, ({ path, sub, code, hidden }) => {
    if (code || hidden) return null;
    if (!path) return sub ? { path: refOf(from).path, sub } : null;
    const file = metadataCache.getFirstLinkpathDest(path, from.path);
    if (!file || metadataCache.getFirstLinkpathDest(path, into.path) === file) return null;
    return file.extension === 'md' ? { path: refOf(file).path, sub } : { path: file.path, sub, isWhole: true };
  });
}
