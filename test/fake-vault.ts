// A vault small enough to hold in one object. Notes are plain markdown; the
// metadata cache (frontmatter, links in it, sections, headings, list items,
// blocks) is
// derived the way Obsidian would derive it, for the shapes this plugin reads.
//
// It is an adapter for Obsidian's `App`, and it covers both halves of what the
// plugin does through that seam: the reads, and the whole write surface —
// `vault.process` (a block id), `fileManager.processFrontMatter` (every typed
// Link, and the Bookmark's `next`) and `vault.create` (today's Sitting), plus
// `vault.read`, which unmark.ts wants uncached. Every
// write is recorded in `writes`. Before 2026-09-16 the frontmatter write was
// missing, and `src/links.ts` — 220 lines carrying "every relation is written
// on both ends" — could not be reached by a test at all.

import type { App, TFile } from 'obsidian';
import { parse } from 'yaml';
import { markdownLines } from '../src/markdown-lines';

type Pos = { start: { line: number; col: number; offset: number }; end: { line: number; col: number; offset: number } };
const pos = (start: number, end: number): Pos => ({
  start: { line: start, col: 0, offset: 0 },
  end: { line: end, col: 0, offset: 0 },
});

const ID_AT_END = /(?:\s|^)\^([A-Za-z0-9-]+)\s*$/;

function parseFrontmatter(lines: string[]): { frontmatter: Record<string, unknown>; end: number } {
  if (lines[0] !== '---') return { frontmatter: {}, end: -1 };
  const fm: Record<string, unknown> = {};
  let i = 1;
  let key: string | null = null;
  for (; i < lines.length && lines[i] !== '---'; i++) {
    const line = lines[i] as string;
    const item = /^\s*-\s+(.*)$/.exec(line);
    if (item && key) {
      (fm[key] as unknown[]).push(unquote(item[1] as string));
      continue;
    }
    const kv = /^([\w-]+):\s*(.*)$/.exec(line);
    if (!kv) continue;
    key = kv[1] as string;
    const raw = (kv[2] as string).trim();
    if (raw === '') fm[key] = [];
    else if (raw.startsWith('{')) fm[key] = parse(raw);
    else if (raw.startsWith('[') && raw.endsWith(']')) fm[key] = raw.slice(1, -1).split(',').map((v) => unquote(v.trim()));
    else fm[key] = unquote(raw);
  }
  return { frontmatter: fm, end: i };
}

function unquote(v: string): string {
  return /^["'].*["']$/.test(v) ? v.slice(1, -1) : v;
}

/** A wikilink or anything with YAML punctuation in it goes back out quoted. */
function quoteIfNeeded(v: string): string {
  return /^\[\[|[:#]/.test(v) ? `"${v}"` : v;
}

/**
 * Write a frontmatter object back into a note, in the shape `parseFrontmatter`
 * reads: scalars inline, lists as `key:` then indented `- item` lines. Creates
 * the block when the note has none, and drops it when nothing is left.
 */
function writeFrontmatter(markdown: string, fm: Record<string, unknown>): string {
  const lines = markdown.split('\n');
  const { end } = parseFrontmatter(lines);
  const body = end >= 0 ? lines.slice(end + 1) : lines;
  const keys = Object.keys(fm);
  if (keys.length === 0) return body.join('\n');
  const head = ['---'];
  for (const key of keys) {
    const value = fm[key];
    if (Array.isArray(value)) {
      head.push(`${key}:`);
      for (const v of value) head.push(`  - ${quoteIfNeeded(String(v))}`);
    } else {
      head.push(`${key}: ${quoteIfNeeded(String(value))}`);
    }
  }
  head.push('---');
  return [...head, ...body].join('\n');
}

function cacheOf(text: string) {
  const markdown = text.replace(/\r\n/g, '\n');
  const lines = markdown.split('\n');
  const { frontmatter, end } = parseFrontmatter(lines);
  const sections: { type: string; id?: string; position: Pos }[] = [];
  const headings: { heading: string; level: number; position: Pos }[] = [];
  const listItems: { id?: string; parent: number; position: Pos }[] = [];
  const blocks: Record<string, { id: string; position: Pos }> = {};
  const tags: { tag: string; position: Pos }[] = [];
  const frontmatterLinks: { key: string; link: string; original: string; displayText?: string }[] = [];

  // A link deep in a property is one too, under the names that lead to it (seen in 1.13.3).
  const nested = (key: string, value: unknown): void => {
    if (typeof value === 'string') {
      const m = /^\[\[([^\]|]+)(?:\|([^\]]*))?\]\]$/.exec(value);
      if (m?.[1]) frontmatterLinks.push({ key, link: m[1], original: value, displayText: m[2] ?? m[1] });
    } else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) nested(`${key}.${k}`, v);
    }
  };
  for (const [key, value] of Object.entries(frontmatter)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      nested(key, value);
      continue;
    }
    const values = Array.isArray(value) ? value.map(String) : [String(value)];
    values.forEach((v, i) => {
      const m = /^\[\[([^\]|]+)(?:\|([^\]]*))?\]\]$/.exec(v);
      if (!m) return;
      const link = m[1] as string;
      const entry = { key: values.length > 1 ? `${key}.${i}` : key, link, original: v, displayText: m[2] ?? link };
      frontmatterLinks.push(entry);
    });
  }

  if (end >= 0) sections.push({ type: 'yaml', position: pos(0, end) });
  // The plugin's own reader: that it reads as Obsidian does is tested in the lab.
  markdownLines(lines.slice(end + 1).join('\n')).forEach(({ line, level }, n) => {
    if (level) headings.push({ heading: line.replace(/^\s*#{1,6}(?=\s|$)/, '').trim(), level, position: pos(end + 1 + n, end + 1 + n) });
  });
  const read = markdownLines(lines.slice(end + 1).join('\n'));
  /** The last line of a block of code or of a comment that begins on line `n`, or null when none does. */
  const verbatimTo = (n: number): number | null => {
    const kind = read[n - end - 1]?.verbatim;
    if (kind !== 'fence' && kind !== 'comment') return null;
    const closes = (line: string): boolean => (kind === 'fence' ? /^\s*(?:`{3,}|~{3,})\s*$/.test(line) : line.includes('%%'));
    let to = n + 1;
    while (to < lines.length && !closes(lines[to] as string)) to++;
    return Math.min(to, lines.length - 1);
  };
  let i = end + 1;
  while (i < lines.length) {
    const to = verbatimTo(i);
    if (to !== null) {
      sections.push({ type: read[i - end - 1]?.verbatim === 'fence' ? 'code' : 'comment', position: pos(i, to) });
      i = to + 1;
      continue;
    }
    if ((lines[i] as string).trim() === '') {
      i++;
      continue;
    }
    const start = i;
    // A heading ends a block, and is one.
    const isHeading = (line: string): boolean => /^#{1,6}\s/.test(line);
    while (i + 1 < lines.length && (lines[i + 1] as string).trim() !== '' && !isHeading(lines[i] as string) && !isHeading(lines[i + 1] as string) && verbatimTo(i + 1) === null && !((lines[start] as string).startsWith('|') && !(lines[i + 1] as string).includes('|'))) i++;
    // What is set in after an empty line is a part of the item above it.
    if (/^[-*+]\s/.test(lines[start] as string)) while (/^ {2,}\S/.test(lines[i + 2] ?? '') && lines[i + 1]?.trim() === '') i += 2;
    const chunk = lines.slice(start, i + 1);
    const first = chunk[0] as string;
    const type = /^#{1,6}\s/.test(first) ? 'heading' : /^\s*[-*+]\s/.test(first) ? 'list' : first.startsWith('>') ? 'blockquote' : /^(?:```|~~~)/.test(first) ? 'code' : /^\|?\s*:?-+:?\s*(?:\||$)/.test(chunk[1] ?? '') && first.includes('|') ? 'table' : /^%%/.test(first) ? 'comment' : 'paragraph';
    const section: { type: string; id?: string; position: Pos } = { type, position: pos(start, i) };
    if (type === 'list') {
      chunk.forEach((line, j) => {
        // A line without a mark goes on in the item above it.
        if (j > 0 && !/^\s*(?:[-*+]|\d+[.)])\s/.test(line)) {
          const above = listItems.at(-1);
          if (above && line.trim()) above.position = pos(above.position.start.line, start + j);
          return;
        }
        const item: { id?: string; parent: number; position: Pos } = { parent: -start, position: pos(start + j, start + j) };
        const id = ID_AT_END.exec(line)?.[1];
        if (id) {
          item.id = id;
          blocks[id] = { id, position: item.position };
        }
        listItems.push(item);
      });
    } else {
      const id = ID_AT_END.exec(chunk[chunk.length - 1] as string)?.[1];
      if (id) {
        section.id = id;
        blocks[id] = { id, position: section.position };
      }
    }
    for (const m of chunk.join(' ').matchAll(/(?:^|\s)(#[^\s#^]+)/g)) tags.push({ tag: m[1] as string, position: section.position });
    sections.push(section);
    i++;
  }
  // Body wikilinks, as Obsidian caches them: `links` for `[[x]]`, `embeds` for `![[x]]`.
  const links: { link: string; original: string; displayText: string; position: Pos }[] = [];
  const embeds: { link: string; original: string; displayText: string; position: Pos }[] = [];
  lines.forEach((line, n) => {
    if (n <= end) return;
    for (const m of line.matchAll(/(!?)\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g)) {
      const entry = { link: m[2] as string, original: m[0], displayText: m[3] ?? (m[2] as string), position: pos(n, n) };
      (m[1] ? embeds : links).push(entry);
    }
  });
  return { frontmatter, frontmatterLinks, sections, headings, listItems, blocks, tags, links, embeds };
}

export interface FakeVault {
  app: App;
  file(path: string): TFile;
  text(path: string): string;
  /** The frontmatter of a note as the cache reads it back. */
  frontmatter(path: string): Record<string, unknown>;
  /** Every write, in order: a block id, a frontmatter property, or a new note. */
  writes: { path: string; text: string }[];
  /** What went to the trash, in order. */
  trash: string[];
  /** Every note there is. */
  notes(): Record<string, string>;
}

/** Hooks for tests that need to control WHEN a read lands, not just what it returns. */
export interface VaultHooks {
  /**
   * Awaited before every `cachedRead`. Lets a test hold one read open while
   * another completes, which is the only way to land two vault-reading calls
   * out of the order they were made.
   */
  beforeRead?: (path: string) => Promise<void> | void;
}

export function fakeVault(notes: Record<string, string>, hooks: VaultHooks = {}): FakeVault {
  const bodies = new Map(Object.entries(notes));
  const folders = new Set<string>();
  const fileOf = (path: string): TFile =>
    ({ path, basename: path.replace(/^.*\//, '').replace(/\.md$/, ''), extension: 'md', stat: { ctime: 0, mtime: 0, size: 0 } }) as TFile;
  const files = [...bodies.keys()].map(fileOf);
  const byPath = new Map(files.map((f) => [f.path, f]));
  for (const path of bodies.keys()) {
    const slash = path.lastIndexOf('/');
    if (slash > 0) folders.add(path.slice(0, slash));
  }
  const writes: { path: string; text: string }[] = [];
  const trash: string[] = [];
  const record = (path: string, text: string) => {
    bodies.set(path, text);
    writes.push({ path, text });
  };
  // Read once for each text, as Obsidian does.
  const caches = new Map<string, { text: string; cache: ReturnType<typeof cacheOf> }>();
  const cacheNow = (path: string): ReturnType<typeof cacheOf> => {
    const text = bodies.get(path) ?? '';
    const known = caches.get(path);
    if (known?.text === text) return known.cache;
    const cache = cacheOf(text);
    caches.set(path, { text, cache });
    return cache;
  };
  const resolve = (link: string): TFile | null =>
    byPath.get(`${link}.md`) ?? files.find((f) => f.basename === link || f.path === link) ?? null;

  const app = {
    // No note is open in an editor.
    workspace: { getActiveViewOfType: () => null, getLeavesOfType: () => [], getLastOpenFiles: () => [] },
    vault: {
      // Nothing outside the app writes here, so the disk is what the app knows.
      adapter: {
        stat: async () => ({ type: 'file', ctime: 0, mtime: 0, size: 0 }),
        exists: async (path: string) => bodies.has(path),
        read: async (path: string) => bodies.get(path) ?? '',
        write: async (path: string, text: string) => { bodies.set(path, text); },
        remove: async (path: string) => { bodies.delete(path); },
      },
      // Obsidian's own trash or the system's: a deleted note can be put back.
      getConfig: () => undefined,
      getFiles: () => files,
      getMarkdownFiles: () => files,
      cachedRead: async (f: TFile) => {
        await hooks.beforeRead?.(f.path);
        return bodies.get(f.path) ?? '';
      },
      // The uncached read is the same text here: nothing in this vault lags its cache.
      read: async (f: TFile) => {
        await hooks.beforeRead?.(f.path);
        return bodies.get(f.path) ?? '';
      },
      getFileByPath: (path: string) => byPath.get(path) ?? null,
      getAbstractFileByPath: (path: string) => byPath.get(path) ?? (folders.has(path) ? { path } : null),
      getFolderByPath: (path: string) => (folders.has(path) ? { path } : null),
      createFolder: async (path: string) => {
        folders.add(path);
      },
      // Obsidian refuses to create over a note that exists.
      create: async (path: string, data: string) => {
        if (byPath.has(path)) throw new Error('File already exists.');
        const f = fileOf(path);
        files.push(f);
        byPath.set(path, f);
        record(path, data);
        return f;
      },
      process: async (f: TFile, fn: (data: string) => string) => {
        const next = fn(bodies.get(f.path) ?? '');
        record(f.path, next);
        return next;
      },
    },
    fileManager: {
      // Obsidian hands the callback a plain object and writes back whatever it
      // leaves behind, including deletions. The note's body is untouched.
      processFrontMatter: async (f: TFile, fn: (fm: Record<string, unknown>) => void) => {
        const data = bodies.get(f.path) ?? '';
        const { frontmatter } = parseFrontmatter(data.split('\n'));
        fn(frontmatter);
        record(f.path, writeFrontmatter(data, frontmatter));
      },
      // Gone from the vault, as far as anything here can see.
      trashFile: async (f: TFile) => {
        bodies.delete(f.path);
        byPath.delete(f.path);
        const at = files.findIndex((x) => x.path === f.path);
        if (at >= 0) files.splice(at, 1);
        trash.push(f.path);
      },
      // A rename changes the links in every note, in properties too, to the full new path.
      renameFile: async (f: TFile, path: string) => {
        const from = f.path;
        const links = (link: string): boolean => resolve(link)?.path === from;
        const now = path.replace(/\.md$/, '');
        const to = (text: string): string => text.replace(/(\[\[)([^\]|#\n]+)/g, (whole, open: string, link: string) => (links(link) ? open + now : whole));
        // In a property that holds an object, only a value that is a link and nothing else.
        const line = (l: string): string => (/^[\w-]+: \{/.test(l) ? l.replace(/(^|[^\\])("\[\[[^"\]]+\]\]")/g, (_, before: string, value: string) => before + to(value)) : to(l));
        const changed = [...bodies].map(([p, text]): [string, string] => [p, text.split('\n').map(line).join('\n')]);
        for (const [p, text] of changed) bodies.set(p, text);
        bodies.set(path, bodies.get(from) ?? '');
        bodies.delete(from);
        byPath.delete(from);
        Object.assign(f, { path, basename: path.replace(/^.*\//, '').replace(/\.md$/, '') });
        byPath.set(path, f);
      },
    },
    metadataCache: {
      getFileCache: (f: TFile) => (bodies.has(f.path) ? cacheNow(f.path) : null),
      getFirstLinkpathDest: (link: string) => resolve(link),
      // Recomputed on read: a link written this tick is resolved on the next.
      // Only frontmatter links, which is where every typed Link lives.
      get resolvedLinks(): Record<string, Record<string, number>> {
        const out: Record<string, Record<string, number>> = {};
        for (const f of files) {
          const counts: Record<string, number> = {};
          for (const fl of cacheNow(f.path).frontmatterLinks) {
            const dest = resolve(fl.link.split('#')[0] as string);
            if (dest) counts[dest.path] = (counts[dest.path] ?? 0) + 1;
          }
          out[f.path] = counts;
        }
        return out;
      },
    },
  } as unknown as App;
  return {
    app,
    file: (path) => byPath.get(path) as TFile,
    text: (path) => bodies.get(path) ?? '',
    frontmatter: (path) => parseFrontmatter((bodies.get(path) ?? '').replace(/\r\n/g, '\n').split('\n')).frontmatter,
    writes,
    trash,
    notes: () => Object.fromEntries([...bodies].sort(([a], [b]) => a.localeCompare(b))),
  };
}

/** A deterministic random source for balance tests. */
export function mulberry32(seed: number): () => number {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A random source that replays a fixed sequence. */
export function sequence(values: number[]): () => number {
  let i = 0;
  return () => values[i++ % values.length] as number;
}
