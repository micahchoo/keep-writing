// Obsidian's own Daily notes plugin, read so keep-writing can share its folder.
//
// Nothing read it until 2026-09-29. Someone who keeps a journal in `Journal/`
// got a second daily note in `Sittings/`, and the opening question went into
// the one they do not use.
//
// The core plugin is not in the published API: `app.internalPlugins` and its
// `options` are read by duck-typing, and anything unexpected reads as "no
// daily notes", which is what the plugin assumed before. Today's note is made
// by the core plugin's own command (main.ts#openSitting), so its date format
// and template are the owner's and nothing here formats a date.

import { moment } from 'obsidian';
import type { App, TFile } from 'obsidian';

export interface DailyNotes {
  /** Without slashes; '' is the vault's top level. */
  folder: string;
  format: string;
  template: string;
}

/**
 * The core plugin's default format, which is what an empty `options` means —
 * and the one keep-writing names its own Sittings by (interview.ts#dayStamp).
 */
export const DAY_FORMAT = 'YYYY-MM-DD';

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** The core Daily notes plugin's settings, when it is on. */
export function dailyNotesOf(app: App): DailyNotes | null {
  const plugins = (app as { internalPlugins?: { getPluginById?: (id: string) => unknown } }).internalPlugins;
  const plugin = plugins?.getPluginById?.('daily-notes') as { enabled?: unknown; instance?: { options?: unknown } } | null | undefined;
  if (plugin?.enabled !== true) return null;
  const options = plugin.instance?.options;
  if (!options || typeof options !== 'object') return null;
  const o = options as Record<string, unknown>;
  return {
    folder: str(o['folder']).replace(/^\/+|\/+$/g, ''),
    format: str(o['format']) || DAY_FORMAT,
    template: str(o['template']),
  };
}

export type DailyAdvice =
  | { kind: 'none' }
  | { kind: 'same' }
  | { kind: 'offer'; folder: string }
  | { kind: 'top-level' };

/**
 * Pure: what settings says about the daily notes folder. A folder is offered,
 * never switched to: it changes where questions land. The top level is not
 * offered: a Sitting is a note in the Sittings folder, and there every loose
 * note in the vault would be one.
 */
export function dailyAdvice(daily: DailyNotes | null, sittingsFolder: string): DailyAdvice {
  if (!daily) return { kind: 'none' };
  if (!daily.folder) return { kind: 'top-level' };
  if (daily.folder === sittingsFolder) return { kind: 'same' };
  return { kind: 'offer', folder: daily.folder };
}

/** Does the core plugin write today's note into the Sittings folder? Then it makes it. */
export function sharesDailyFolder(daily: DailyNotes | null, sittingsFolder: string): boolean {
  return !!daily && !!daily.folder && daily.folder === sittingsFolder;
}

/** What a sync tool puts behind the name of a second version: Syncthing; Dropbox, Nextcloud and Obsidian Sync. */
const CONFLICT = /\.sync-conflict-\d{8}-\d{6}(?:-\w+)?$|\s*\([^()]*conflict[^()]*\)$/i;
/** And a program that makes "2026-03-01 2" or "2026-03-01 (1)" of it. */
const NUMBERED = /\s+(?:\d{1,2}|\(\d{1,2}\))$/;
const ISO = /\d{4}-\d{2}-\d{2}/;

/** Whether a sync tool, or a copy, made this name from another. */
export const isCopyName = (basename: string): boolean => CONFLICT.test(basename) || (ISO.test(basename) && NUMBERED.test(basename));

/** Obsidian hands moment on without its types where the package is not installed beside it. This is the one thing asked of it. */
type Parse = (text: string, format: string, strict: true) => { isValid(): boolean; format(as: string): string };

/**
 * Which day a daily note is, as 2026-03-01: by its name, in the form that Obsidian's Daily notes plugin is set to or
 * in that one, or else the day the file was made. A conflict copy is of the day its first version is.
 */
export const dayOfNote = (file: TFile, folder: string, format: string): string =>
  namedDay(file, folder, format) ?? (moment as unknown as (ms: number) => { format(as: string): string })(file.stat.ctime).format(DAY_FORMAT);

/** The day that the name says, or null. */
function namedDay(file: TFile, folder: string, format: string): string | null {
  const path = file.path.slice(folder.length + 1).replace(/\.md$/, '').replace(CONFLICT, '');
  const name = path.slice(path.lastIndexOf('/') + 1);
  // The form that is set comes first: in YYYY-DD-MM, "2026-05-01" is a day in January.
  if (format !== DAY_FORMAT) {
    for (const said of new Set([path, name, path.replace(NUMBERED, ''), name.replace(NUMBERED, '')])) {
      const day = (moment as unknown as Parse)(said, format, true);
      if (day.isValid()) return day.format(DAY_FORMAT);
    }
  }
  return ISO.exec(name)?.[0] ?? null;
}

const formatIn = (app: App, folder: string): string => {
  const daily = dailyNotesOf(app);
  return daily?.folder === folder ? daily.format : DAY_FORMAT;
};

/** The same, with the form of the names that is set for this folder. */
export function dayIn(app: App, folder: string): (file: TFile) => string {
  const format = formatIn(app, folder);
  return (file) => dayOfNote(file, folder, format);
}

/** And by the name alone: the time of a file is the day of the last sync on a new device. */
export function namedDayIn(app: App, folder: string): (file: TFile) => string | null {
  const format = formatIn(app, folder);
  return (file) => namedDay(file, folder, format);
}

/**
 * Whether a daily note that has just come into the vault is a new day. A sync brings notes too, and Obsidian does not
 * say which it was: until 0.13.0 each old day that came to a new device got a question that nobody had been asked.
 * The name that the Daily notes plugin gives today is always new: "2026-03-01 9" can be a copy or a form with the
 * week in it, and a note for a week or a month is read as its first day.
 */
export const isNewDay = (app: App, file: TFile, folder: string, today: string, now = Date.now()): boolean =>
  !isTemplate(app, file.path) && (isNamedNow(app, file, folder, now) || (dayIn(app, folder)(file) >= today && !isCopyName(file.basename)));

/** Whether it has the name that the Daily notes plugin gives today. */
export function isNamedNow(app: App, file: TFile, folder: string, now: number): boolean {
  const daily = dailyNotesOf(app);
  return daily?.folder === folder && file.path === `${folder}/${(moment as unknown as (ms: number) => { format(as: string): string })(now).format(daily.format)}.md`;
}

/** Whether a note is a template: a question in one was asked of nobody. */
export function isTemplate(app: App, path: string): boolean {
  if (path.split('/').slice(0, -1).some((part) => /^_?templates?$/i.test(part))) return true;
  const plugins = (app as { internalPlugins?: { getPluginById?: (id: string) => unknown } }).internalPlugins;
  const templates = plugins?.getPluginById?.('templates') as { instance?: { options?: { folder?: unknown } } } | null | undefined;
  const folder = str(templates?.instance?.options?.folder).replace(/^\/+|\/+$/g, '');
  const daily = dailyNotesOf(app)?.template.replace(/^\/+|\.md$/g, '');
  return (!!folder && path.startsWith(`${folder}/`)) || (!!daily && path === `${daily}.md`);
}
