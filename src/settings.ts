// Plugin settings and the settings tab.

import { BANK_SHARE, bankNotes } from './bank';
import { bankKey, bankWeight, normalizeBankWeights } from './bank-mix';
import type { BankWeights } from './bank-mix';
import { BankInstallModal, NewBankModal, offerBankUpdate, openBankNote } from './bank-modals';
import { STARTER_BANK } from './starter-bank';
import { CRAFT_LENS, FOLLOW_UP_LENS, INVITATION_LENS, LENS_VERSION, MAX_LENS_WORDS, MAX_STANCE_WORDS, STANCE, lensProblem, lensText, readLens } from './lens';
import { paragraphJar, paragraphsByFolder } from './paragraphs';
import { serverAdvice } from './endpoint';
import { dailyAdvice, dailyNotesOf } from './daily';
import type { Advice, Probe } from './endpoint';
import { DropdownComponent, ExtraButtonComponent, Notice, PluginSettingTab, TFolder } from 'obsidian';
import type { App, EventRef, Plugin, Setting, SettingDefinitionItem, SettingGroupItem, TAbstractFile } from 'obsidian';

export interface KeepWritingSettings {
  /** OpenAI-compatible endpoint base URL for bonsai. */
  baseUrl: string;
  /** Model id sent to the endpoint. */
  model: string;
  /**
   * Bearer token for the endpoint. Empty for a local server, which is the
   * default: nothing configured, nothing leaves the machine. Stored in
   * Obsidian secret storage; never written to plugin data.
   */
  apiKey: string;
  bankShare: number;
  /** Relative weights by bank note path, inside bankFolder. Zero pauses a bank. */
  bankWeights: BankWeights;
  /**
   * Ceiling on the model's reply, in tokens. A ceiling and not a target: a
   * model that stops early costs what it generated. See BonsaiConfig#maxTokens
   * for why 256 was too small to ship.
   */
  maxTokens: number;
  /** When off, follow-ups and Proposals are not attempted. */
  enableModel: boolean;
  /**
   * The owner's Lenses, at most MAX_LENS_WORDS each. '' means the shipped one
   * (lens.ts), so an owner who never edited the box gets a better default
   * when a release brings one.
   */
  craftLens: string;
  invitationLens: string;
  /** The Follow-up's Lens, the same way. */
  followUpLens: string;
  /** Who asks, at most MAX_STANCE_WORDS. '' means the shipped one. */
  stance: string;
  /** The shape the Lenses are stored in (lens.ts#LENS_VERSION). */
  lensVersion: number;
  /** Folder that holds Sittings (daily notes). */
  sittingsFolder: string;
  /** Folder that holds Bank notes. */
  bankFolder: string;
  /**
   * Folders whose paragraphs the draw may reach. The daily notes folder is in
   * here by default, so the owner's own answers come back to them; a folder of
   * finished writing is the other thing most people add.
   *
   * This was the compiled-in name `Pieces` until 2026-09-17, which is a folder
   * only this vault has.
   */
  writingFolders: string[];
  /**
   * Whether the starter Bank has been offered. Set by EITHER answer, so the
   * offer is made once and never again; the command stays in the palette for
   * anyone who said no and changed their mind.
   */
  starterOffered: boolean;
  /**
   * The plugin version whose new questions were last offered to installed
   * banks. Once per version, like `starterOffered`: the command stays.
   */
  updateOfferedFor: string;
  /**
   * The questions from old notes that the owner does not want offered: an id made from the words of each, and not the words
   * (own-questions.ts). They are of private notes, and this file can go to other places than the notes.
   */
  refusedQuestions: string[];
}

/** A share between 0 and 1, or the default for anything that is not one. Read at load and at the slider. */
export function normalizeBankShare(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : BANK_SHARE;
}

export const DEFAULT_SETTINGS: KeepWritingSettings = {
  baseUrl: 'http://127.0.0.1:8088/v1',
  model: 'qwen3.8-27b',
  apiKey: '',
  bankShare: BANK_SHARE,
  bankWeights: {},
  maxTokens: 2048,
  enableModel: true,
  craftLens: '',
  invitationLens: '',
  followUpLens: '',
  stance: '',
  lensVersion: LENS_VERSION,
  sittingsFolder: 'Sittings',
  bankFolder: 'Bank',
  writingFolders: ['Sittings'],
  starterOffered: false,
  updateOfferedFor: '',
  refusedQuestions: [],
};

const isText = (v: unknown): v is string => typeof v === 'string';
const text = (v: unknown): string | null => (isText(v) && v.trim() ? v.trim() : null);
const folder = (v: unknown): string | null => (isText(v) ? stripSlashes(v) || null : null);
/** Words of the owner's that are too long for the box are not used, and not thrown away either. */
const lens = (max?: number) => (v: unknown): string | null => (isText(v) ? readLens(v, max) || (v.trim() ? null : '') : null);
const isPlain = (v: unknown): v is object => !!v && typeof v === 'object' && !Array.isArray(v);

/** How each setting is read from the file: the value, or null when what stands there is none. */
const READ: { [K in Exclude<keyof KeepWritingSettings, 'apiKey'>]: (v: unknown) => KeepWritingSettings[K] | null } = {
  baseUrl: text,
  model: text,
  bankShare: (v) => (typeof v === 'number' && Number.isFinite(v) ? normalizeBankShare(v) : null),
  bankWeights: (v) => (isPlain(v) ? normalizeBankWeights(v) : null),
  maxTokens: (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 1 ? Math.floor(v) : null),
  enableModel: (v) => (typeof v === 'boolean' ? v : null),
  craftLens: lens(),
  invitationLens: lens(),
  followUpLens: lens(),
  stance: lens(MAX_STANCE_WORDS),
  lensVersion: (v) => (typeof v === 'number' ? v : null),
  sittingsFolder: folder,
  bankFolder: folder,
  writingFolders: (v) => (Array.isArray(v) && v.every(isText) ? readFolders(v) : null),
  starterOffered: (v) => (typeof v === 'boolean' ? v : null),
  updateOfferedFor: (v) => (isText(v) ? v : null),
  refusedQuestions: (v) => (Array.isArray(v) && v.every(isText) ? [...new Set(v)] : null),
};

/** What a person calls the settings that they can see. The others are the plugin's own notes. */
const CALLED: Partial<Record<keyof KeepWritingSettings, string>> = {
  baseUrl: 'Server address', model: 'Model name', bankShare: 'Use saved questions', bankWeights: 'How often each bank appears', maxTokens: 'Response length limit', enableModel: 'Generate questions with AI',
  craftLens: 'When you ask about a paragraph', invitationLens: 'When a paragraph is drawn', followUpLens: 'When you mark an answer', stance: 'Who is asking', sittingsFolder: 'Daily notes folder', bankFolder: 'Question bank folder', writingFolders: 'Ask about writing in',
};

/** Pure: the refused questions in what was read from the settings file, whatever that is. */
export const refusedIn = (data: unknown): string[] => (isPlain(data) ? READ.refusedQuestions((data as Record<string, unknown>)['refusedQuestions']) ?? [] : []);

export interface ReadSettings {
  settings: KeepWritingSettings;
  /**
   * What stood in the file and could not be used, with the value that is used in its place. It goes back into the file
   * at each save, until its owner changes that setting.
   */
  unread: Map<string, { stands: unknown; used: string }>;
  /** The names of those that a person knows. */
  names: string[];
}

/**
 * Pure: the settings a file holds. One value of a wrong type is that value's own default, and the rest is kept: a folder
 * that was a number stopped the whole plugin from loading (until 0.13.0). What the plugin does not know stays too.
 */
export function readSettings(stored: Record<string, unknown>): ReadSettings {
  const settings: KeepWritingSettings = { ...DEFAULT_SETTINGS, writingFolders: [...DEFAULT_SETTINGS.writingFolders], bankWeights: {} };
  const unread: ReadSettings['unread'] = new Map();
  const names: string[] = [];
  for (const [key, value] of Object.entries(stored)) {
    if (key === 'apiKey' || key === '__proto__') continue;
    if (!Object.hasOwn(READ, key)) {
      Object.assign(settings, { [key]: value });
      continue;
    }
    const known = key as keyof typeof READ;
    let read: unknown = READ[known](value);
    // Of a list of folders, those that are folders.
    if (known === 'writingFolders' && read === null && Array.isArray(value)) read = readFolders(value).length ? readFolders(value) : null;
    if (read !== null) Object.assign(settings, { [known]: read });
    // An empty box is a value left out, and a list with one wrong thing in it is not as it was.
    if (read === null ? value !== '' && value !== undefined : known === 'writingFolders' && !(value as unknown[]).every(isText)) {
      unread.set(known, { stands: value, used: JSON.stringify(settings[known]) });
      const name = CALLED[known];
      if (name) names.push(name);
    }
  }
  return { settings, unread, names };
}

/** Pure: what goes into the file. A value that could not be read stays as it stood, until the setting has another value than the one used for it. */
export function settingsToSave({ apiKey: _apiKey, ...settings }: KeepWritingSettings, unread: ReadSettings['unread']): Record<string, unknown> {
  const out: Record<string, unknown> = { ...settings };
  for (const [key, { stands, used }] of unread) {
    if (JSON.stringify(out[key]) === used) out[key] = stands;
    else unread.delete(key);
  }
  return out;
}

export interface SettingsHost extends Plugin {
  settings: KeepWritingSettings;
  saveSettings(): Promise<void>;
  /** Ask the address in settings, and the usual local servers, what models they have. */
  findServers(): Promise<Probe[]>;
}

/**
 * The settings tab, declared rather than drawn.
 *
 * This built the tab imperatively in `display()` until 2026-09-17, which works
 * on every version but leaves the settings out of Obsidian's settings SEARCH:
 * the app can only index what it can read as data. `getSettingDefinitions()`
 * is that data, the base `display()` renders it, and the same array is what
 * search reads — one description of each setting, not two. It arrived in
 * 1.13.0, which is why `minAppVersion` is 1.13.0.
 *
 * Every folder is chosen from a dropdown of the vault's folders. Naming
 * folders is most of what this tab does, and anything typed can name a folder
 * that is not there and say nothing: a textarea once held `Pieces` twice and
 * no daily notes folder, and nothing on the tab showed it.
 *
 * The writing folders are a list, and no declarative control holds a list, so
 * that one row is drawn by hand like the API key. Each chosen folder shows with
 * a button to take it out, and one dropdown adds another.
 */
export class KeepWritingSettingTab extends PluginSettingTab {
  private bankRows = new Map<string, Setting>();
  /** What the last check found; null until the owner checks. */
  advice: Advice | null = null;
  private probes: Probe[] = [];

  constructor(app: App, private host: SettingsHost) {
    super(app, host);
  }

  /**
   * Take the folder Obsidian's Daily notes plugin writes to. The old Sittings
   * folder is swapped for it among the writing folders when it was one, so
   * the owner's answers keep coming back to them; if it was not, it is not
   * added.
   */
  async adoptDailyFolder(folder: string): Promise<void> {
    const s = this.host.settings;
    s.writingFolders = s.writingFolders.map((f) => (f === s.sittingsFolder ? folder : f));
    s.sittingsFolder = folder;
    await this.host.saveSettings();
    this.update();
  }

  /**
   * What the Daily notes plugin means for the folder above: another folder to
   * offer, or a top level that cannot be shared. Asked again at every render,
   * because the owner can change that plugin while this tab is closed.
   */
  private dailyDefinitions(): SettingGroupItem<ControlKey>[] {
    const advice = () => dailyAdvice(dailyNotesOf(this.app), this.host.settings.sittingsFolder);
    const offered = advice();
    return [
      {
        name: 'Use your daily notes folder',
        desc: offered.kind === 'offer'
          ? `Obsidian’s daily notes go to ${offered.folder}. Use it, so questions go into the notes you already keep, made with your own template.`
          : '',
        visible: () => advice().kind === 'offer',
        searchable: false,
        action: () => {
          const now = advice();
          if (now.kind === 'offer') void this.adoptDailyFolder(now.folder).catch(showSettingsError);
        },
      },
      {
        name: 'Your daily notes are at the top of the vault',
        desc: 'Questions go into notes in one folder. To have them in your daily notes, set a folder in Obsidian’s Daily notes settings, then choose it above.',
        visible: () => advice().kind === 'top-level',
        searchable: false,
      },
    ];
  }

  /** Ask the servers, keep the answer, and redraw: the rows below read it. */
  async checkServer(): Promise<void> {
    const s = this.host.settings;
    this.probes = await this.host.findServers();
    this.advice = serverAdvice(this.probes, s.baseUrl, s.model);
    this.update();
  }

  /**
   * Move to the server the check found answering. The model moves too when
   * the one in settings is not among its models, to its first: the dropdown
   * shows which, and the owner can change it.
   */
  async useOtherServer(): Promise<void> {
    const other = this.advice?.other;
    if (!other) return;
    const s = this.host.settings;
    s.baseUrl = other.baseUrl;
    if (!other.models.includes(s.model)) s.model = other.models[0] ?? s.model;
    await this.host.saveSettings();
    this.advice = serverAdvice(this.probes, s.baseUrl, s.model);
    this.update();
  }

  override getSettingDefinitions(): SettingDefinitionItem<ControlKey>[] {
    this.bankRows.clear();
    const s = this.host.settings;
    const folders = this.app.vault.getAllFolders(false).map((f) => f.path);
    const bankCount = bankNotes(this.app, s.bankFolder).length;
    return [
      {
        type: 'group',
        heading: 'Vault',
        items: [
          { name: 'Use saved questions (%)', desc: 'How often to choose a saved question instead of asking about your writing. At 70, about seven out of ten choices come from your banks. If one source has nothing available, the other is used.', aliases: ['bank share', 'frequency'], control: { type: 'slider', key: 'bankShare', defaultValue: DEFAULT_SETTINGS.bankShare * 100, min: 0, max: 100, step: 5 } },
          {
            name: 'Daily notes folder',
            desc: "Where your daily notes are. Questions go into today's note.",
            aliases: ['sittings', 'journal', 'diary'],
            control: { type: 'dropdown', key: 'sittingsFolder', defaultValue: DEFAULT_SETTINGS.sittingsFolder, options: folderOptions(folders, [s.sittingsFolder, DEFAULT_SETTINGS.sittingsFolder]) },
          },
          ...this.dailyDefinitions(),
          {
            name: 'Question bank folder',
            desc: 'Where your collections of saved questions live. Each bank is a note you can open and edit.',
            aliases: ['bank'],
            control: { type: 'dropdown', key: 'bankFolder', defaultValue: DEFAULT_SETTINGS.bankFolder, options: folderOptions(folders, [s.bankFolder, DEFAULT_SETTINGS.bankFolder]) },
          },
          {
            name: 'Ask about writing in',
            desc:
              'Choose the notes you want questions about. Your daily notes are included by default. Add other folders to include more of your writing.',
            aliases: ['pieces', 'corpus', 'paragraphs', 'draw', 'writing folders'],
            render: (setting: Setting) => this.writingFolders(setting, folders),
          },
        ],
      },
      {
        type: 'group',
        heading: 'Question banks',
        items: [
          {
            name: 'Install or create banks',
            desc: `A bank is a collection of saved questions. Choose from the included banks, add the new questions a later version brings to the ones you have, or get instructions to make your own. To import a finished bank, put its .md file in ${s.bankFolder}.`,
            aliases: ['import', 'prompts', 'ordinary life', 'rubric', 'agent instructions'],
            render: (setting: Setting) => {
              setting.addButton(button => button.setButtonText('Install banks').onClick(() => {
                new BankInstallModal(this.app, s.bankFolder, () => this.update()).open();
              }));
              setting.addButton(button => button.setButtonText('Add new questions').onClick(() => {
                void offerBankUpdate(this.app, s.bankFolder, STARTER_BANK, { quiet: false }).catch(showSettingsError);
              }));
              setting.addButton(button => button.setButtonText('Create a bank').onClick(() => {
                new NewBankModal(this.app, s.bankFolder, () => this.update()).open();
              }));
            },
          },
          {
            type: 'page',
            name: 'Installed banks',
            desc: `${bankCount} ${bankCount === 1 ? 'bank' : 'banks'}. Choose how often each one appears, pause a bank, or open its note.`,
            items: [
              {
                type: 'group',
                items: [
                  {
                    name: 'How often each bank appears',
                    desc: 'Higher numbers make a bank appear more often: 20 is twice as often as 10. Set 0 to pause it. Percentages assume every bank has unanswered questions; when one runs out, the others take its place.',
                    aliases: ['ratio', 'frequency', 'weight', 'defaults'],
                    render: (setting: Setting) => {
                      setting.addButton(button => button.setButtonText('Restore default frequencies').onClick(() => {
                        this.host.settings.bankWeights = {};
                        void this.host.saveSettings().then(() => this.update()).catch(showSettingsError);
                      }));
                    },
                  },
                  ...this.bankSettings(),
                ],
              },
            ],
          },
        ],
      },
      {
        type: 'group',
        heading: 'AI questions',
        items: [
          {
            name: 'Generate questions with AI',
            desc:
              'Create follow-up questions and questions about your notes. Requires an AI server connection below. Saved questions still work when this is off.',
            control: { type: 'toggle', key: 'enableModel', defaultValue: DEFAULT_SETTINGS.enableModel },
          },
          {
            name: 'Server address',
            desc:
              'Connect to a server with an OpenAI-compatible API. The default address looks for one running on this device. The writing used for a question is sent to this server.',
            aliases: ['url', 'ollama', 'openai', 'server'],
            control: {
              type: 'text',
              key: 'baseUrl',
              defaultValue: DEFAULT_SETTINGS.baseUrl,
              validate: (v) => (isEndpoint(v) ? undefined : 'Enter a full address starting with http:// or https://, such as http://localhost:11434/v1.'),
              disabled: () => !this.host.settings.enableModel,
            },
          },
          {
            name: 'Check the server',
            desc: this.advice?.line ?? 'Ask the server which models it has. Also looks for Ollama and LM Studio on this device.',
            aliases: ['test', 'connection', 'ollama', 'lm studio', 'models'],
            disabled: () => !this.host.settings.enableModel,
            action: () => { void this.checkServer().catch(showSettingsError); },
          },
          {
            name: 'Use the server found on this device',
            desc: this.advice?.other
              ? `${this.advice.other.baseUrl} answered, with ${this.advice.other.models.length} model${this.advice.other.models.length === 1 ? '' : 's'}. Switch to it.`
              : '',
            visible: () => !!this.advice?.other,
            searchable: false,
            action: () => { void this.useOtherServer().catch(showSettingsError); },
          },
          this.modelDefinition(),
          {
            name: 'Response length limit',
            desc: 'Maximum AI response size, measured in tokens (parts of words). Raise this if responses are cut short.',
            aliases: ['tokens', 'max tokens', 'length', 'empty', 'nothing happens'],
            control: {
              type: 'number',
              key: 'maxTokens',
              defaultValue: DEFAULT_SETTINGS.maxTokens,
              min: 256,
              max: 32768,
              step: 256,
              disabled: () => !this.host.settings.enableModel,
            },
          },
          {
            name: 'API key',
            desc:
              'Enter a key if your server requires one. Saved in Obsidian’s secret storage on this device.',
            aliases: ['token', 'bearer', 'secret'],
            // Rendered by hand, not declared: no declarative control masks its
            // input, and a key legible over a shoulder is worse than a setting
            // that is one line longer here.
            render: (setting: Setting) => {
              setting.addText((t) => {
                t.inputEl.type = 'password';
                t.setPlaceholder('None')
                  .setValue(this.host.settings.apiKey)
                  .onChange((v) => void this.setControlValue('apiKey', v));
              });
            },
          },
        ],
      },
      {
        type: 'group',
        heading: 'The AI’s instructions',
        items: [
          {
            name: 'What you can change',
            desc: 'These boxes are the parts of the AI’s instructions that decide how it asks: who is asking, and where to look. The reply format and the rules every question must keep are fixed, so an edit cannot stop questions from arriving. Each box has a way back to the default.',
          },
          ...this.steerDefinitions(),
        ],
      },
    ];
  }

  private bankSettings(): SettingGroupItem<ControlKey>[] {
    const { bankFolder } = this.host.settings;
    const notes = bankNotes(this.app, bankFolder).sort((a, b) => a.path.localeCompare(b.path));
    if (notes.length === 0) return [{ name: 'No banks installed', desc: 'Go back to install a bank, or add a bank note to your question bank folder.' }];
    return notes.map(file => {
      const key = bankKey(file.path, bankFolder);
      return {
        name: file.basename,
        desc: this.bankDescription(key, notes.map(note => bankKey(note.path, bankFolder))),
        aliases: [key, 'bank weight', 'draw ratio'],
        render: (setting: Setting) => {
          this.bankRows.set(key, setting);
          setting.addSlider(slider => slider.setLimits(0, 100, 5)
            .setValue(bankWeight(key, this.host.settings.bankWeights)).onChange(value => {
              this.host.settings.bankWeights = { ...this.host.settings.bankWeights, [key]: value };
              const keys = notes.map(note => bankKey(note.path, bankFolder));
              for (const [rowKey, row] of this.bankRows) row.setDesc(this.bankDescription(rowKey, keys));
              void this.host.saveSettings().catch(showSettingsError);
            }));
          setting.addExtraButton(button => button.setIcon('file-text').setTooltip('Open bank note').onClick(() => {
            void openBankNote(this.app, file).catch(showSettingsError);
          }));
        },
      };
    });
  }

  private bankDescription(key: string, keys: string[]): string {
    const weights = this.host.settings.bankWeights;
    const weight = bankWeight(key, weights);
    const total = keys.reduce((sum, name) => sum + bankWeight(name, weights), 0);
    if (total === 0) return `${key} · Paused. All banks are paused; draws can still use your writing.`;
    return `${key} · ${weight === 0 ? 'Paused' : `${Math.round(weight / total * 100)}% of saved questions`}.`;
  }

  /**
   * The chosen writing folders, each removable and each with its reach, the
   * total the draw can reach, and one dropdown to add another. Counted here,
   * at draw time, not in the definition, which Obsidian reads once at load.
   */
  private writingFolders(setting: Setting, folders: string[]): void {
    const draw = () => {
      const chosen = this.host.settings.writingFolders;
      const counts = paragraphsByFolder(this.app);
      setting.controlEl.empty();
      const list = setting.controlEl.createDiv({ cls: 'kw-folders' });
      const reach = paragraphJar(this.app, chosen).length;
      list.createDiv({ cls: 'kw-reach', text: `Questions can come from ${reachLabel(reach)}.` });
      for (const folder of chosen) {
        const row = list.createDiv({ cls: 'kw-folder' });
        row.createSpan({ text: `${folder} · ${reachLabel(counts.get(folder) ?? 0)}` });
        new ExtraButtonComponent(row).setIcon('x').setTooltip(`Stop reading ${folder}`).onClick(() => {
          void this.setControlValue('writingFolders', withoutFolder(this.host.settings.writingFolders, folder)).then(draw);
        });
      }
      const addable = folderChoices(folders, chosen, counts);
      if (addable.length === 0) return;
      const add = new DropdownComponent(list).addOption('', 'Add a folder…');
      // One by one: an object would put a folder named like a number first.
      for (const [folder, label] of addable) add.addOption(folder, label);
      add.onChange((folder) => {
        if (folder) void this.setControlValue('writingFolders', withFolder(this.host.settings.writingFolders, folder)).then(draw);
      });
    };
    draw();
  }

  /**
   * Both halves of the binding, written out rather than inherited, because two
   * of these keys are not what they look like: `writingFolders` is a list
   * drawn by hand, and a folder the owner somehow empties must fall back to
   * the default rather than storing '' and reaching nothing.
   */
  /**
   * Model name: the server's own list once a check has found one, so a name
   * the server does not have cannot be typed; a text box until then. The
   * name in settings stays offered even when the server lacks it, marked.
   */
  private modelDefinition(): SettingGroupItem<ControlKey> {
    const disabled = () => !this.host.settings.enableModel;
    const models = this.advice?.models;
    if (!models) {
      return {
        name: 'Model name',
        desc: 'The exact name of a model on your server. Check the server above to choose from its list.',
        control: { type: 'text', key: 'model', defaultValue: DEFAULT_SETTINGS.model, disabled },
      };
    }
    const current = this.host.settings.model;
    const options: Record<string, string> = Object.fromEntries(models.map((m) => [m, m]));
    if (!models.includes(current)) options[current] = `${current} (not on this server)`;
    return {
      name: 'Model name',
      desc: 'A model your server has.',
      control: { type: 'dropdown', key: 'model', options, disabled },
    };
  }

  /** One box and its way back, for each part of the instructions the owner can edit. */
  private steerDefinitions(): SettingGroupItem<ControlKey>[] {
    return (Object.keys(STEERS) as SteerKey[]).flatMap((key) => {
      const { name, desc, aliases, max, rows } = STEERS[key];
      return [
        {
          name,
          desc: `${desc} Up to ${max} words.`,
          aliases: [...aliases, 'prompt', 'instructions'],
          control: {
            type: 'textarea' as const,
            key,
            rows,
            validate: (v: string) => lensProblem(v, max),
            disabled: () => !this.host.settings.enableModel,
          },
        },
        {
          // Obsidian keys a row by its name, so each one needs its own.
          name: `Restore “${name}”`,
          desc: 'Put the default text back in the box above.',
          aliases: ['reset', 'default', ...aliases],
          visible: () => this.isEdited(key),
          action: () => { void this.restoreDefault(key).catch(showSettingsError); },
        },
      ];
    });
  }

  /** Does this box hold the owner's own text rather than the shipped one? */
  isEdited(key: SteerKey): boolean {
    return this.host.settings[key] !== '';
  }

  /** Back to the shipped text. Redrawn, because the box's own text changes. */
  async restoreDefault(key: SteerKey): Promise<void> {
    this.host.settings[key] = '';
    await this.host.saveSettings();
    this.update();
  }

  override getControlValue(name: string): unknown {
    const s = this.host.settings;
    const key = name as ControlKey;
    switch (key) {
      case 'writingFolders':
        return s.writingFolders;
      case 'sittingsFolder':
        return s.sittingsFolder;
      case 'bankFolder':
        return s.bankFolder;
      case 'enableModel':
        return s.enableModel;
      case 'baseUrl':
        return s.baseUrl;
      case 'model':
        return s.model;
      case 'maxTokens':
        return s.maxTokens;
      case 'bankShare':
        return Math.round(s.bankShare * 100);
      case 'apiKey':
        return s.apiKey;
      case 'craftLens':
      case 'invitationLens':
      case 'followUpLens':
      case 'stance':
        return lensText(s[key], STEERS[key].shipped);
    }
  }

  override setControlValue(name: string, value: unknown): Promise<void> {
    const s = this.host.settings;
    const text = typeof value === 'string' ? value : '';
    const key = name as ControlKey;
    switch (key) {
      case 'writingFolders':
        s.writingFolders = readFolders(value);
        break;
      case 'sittingsFolder':
        s.sittingsFolder = stripSlashes(text) || DEFAULT_SETTINGS.sittingsFolder;
        break;
      case 'bankFolder':
        s.bankFolder = stripSlashes(text) || DEFAULT_SETTINGS.bankFolder;
        this.update();
        break;
      case 'enableModel':
        s.enableModel = value === true;
        this.refreshDomState(); // the endpoint and model id hang off this one
        break;
      case 'baseUrl':
        s.baseUrl = text.trim() || DEFAULT_SETTINGS.baseUrl;
        // The last check was of another address. Dropped without a redraw,
        // which would take the cursor out of the box being typed in.
        this.advice = null;
        break;
      case 'model':
        s.model = text.trim() || DEFAULT_SETTINGS.model;
        break;
      case 'maxTokens':
        s.maxTokens = typeof value === 'number' && value > 0 ? Math.floor(value) : DEFAULT_SETTINGS.maxTokens;
        break;
      case 'bankShare':
        s.bankShare = normalizeBankShare(typeof value === 'number' ? value / 100 : value);
        break;
      case 'apiKey':
        s.apiKey = text.trim();
        break;
      // Refused over the limit, and the last text stays. The shipped text is
      // stored as '' so it keeps following the shipped one. The restore row
      // hangs off this, re-evaluated in place so the box keeps its cursor.
      case 'craftLens':
      case 'invitationLens':
      case 'followUpLens':
      case 'stance': {
        const { shipped, max } = STEERS[key];
        if (lensProblem(text, max)) return Promise.resolve();
        s[key] = ownLens(text, shipped);
        this.refreshDomState();
        break;
      }
    }
    return this.host.saveSettings();
  }
}

function showSettingsError(error: unknown): void {
  new Notice(error instanceof Error ? error.message : String(error));
}

/** Every setting the tab binds. `starterOffered` is not one: nothing shows it. */
type ControlKey = 'bankShare'
  | 'sittingsFolder'
  | 'bankFolder'
  | 'writingFolders'
  | 'enableModel'
  | 'baseUrl'
  | 'model'
  | 'maxTokens'
  | 'apiKey'
  | SteerKey;

/**
 * The parts of the AI's instructions the owner edits (lens.ts). Four boxes,
 * one rule: show the owner's text or the shipped one, store '' for the shipped
 * one, refuse over the limit, and offer a way back.
 */
const STEERS = {
  stance: {
    name: 'Who is asking',
    desc: 'One sentence naming the interviewer, used when you mark an answer and when you ask about a paragraph.',
    aliases: ['stance', 'interviewer', 'persona'],
    shipped: STANCE,
    max: MAX_STANCE_WORDS,
    rows: 2,
  },
  followUpLens: {
    name: 'When you mark an answer',
    desc: 'Where the AI looks in your answer for the next question.',
    aliases: ['lens', 'follow-up', 'answer'],
    shipped: FOLLOW_UP_LENS,
    max: MAX_LENS_WORDS,
    rows: 8,
  },
  craftLens: {
    name: 'When you ask about a paragraph',
    desc: 'Where the AI looks in a paragraph you chose to be asked about.',
    aliases: ['lens', 'craft', 'revisit', 'selection'],
    shipped: CRAFT_LENS,
    max: MAX_LENS_WORDS,
    rows: 10,
  },
  invitationLens: {
    name: 'When a paragraph is drawn',
    desc: 'How the AI turns a paragraph drawn from your older writing into a question about your life now. It does not ask about the paragraph itself.',
    aliases: ['lens', 'invitation', 'draw'],
    shipped: INVITATION_LENS,
    max: MAX_LENS_WORDS,
    rows: 10,
  },
} as const;

type SteerKey = keyof typeof STEERS;

/** Pure: what to store for a Lens box — the owner's own text, or '' for the shipped one. */
function ownLens(text: string, shipped: string): string {
  const own = text.trim();
  return own === shipped ? '' : own;
}

function stripSlashes(v: string): string {
  return v.trim().replace(/^\/+|\/+$/g, '');
}

/**
 * Pure: a stored list of folders, cleaned. Blank entries and stray slashes are
 * dropped and a folder named twice is named once, because an older version's
 * textarea or a hand edit to data.json can leave any of them, and a trailing
 * slash makes the draw reach nothing.
 */
export function readFolders(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter((f): f is string => typeof f === 'string').map(stripSlashes).filter(Boolean))];
}

/**
 * Pure: a folder dropdown's options, every vault folder sorted, the root left
 * out. `keep` is offered even when no such folder exists yet — the Bank
 * folder is not there until the starter bank is written, and a dropdown that
 * cannot show the current value shows a wrong one.
 */
/** Pure: how a folder's reach is said. */
export function reachLabel(n: number): string {
  return n === 0 ? 'no paragraphs yet' : `${n.toLocaleString('en-US')} paragraph${n === 1 ? '' : 's'}`;
}

/**
 * Pure: the folders the owner may add, as [folder, label], the most writing
 * first. A fresh install names only its empty daily-notes folder, so the
 * folder holding years of writing has to be the one that stands out.
 */
export function folderChoices(folders: string[], chosen: string[], counts: Map<string, number>): [string, string][] {
  const n = (f: string) => counts.get(f) ?? 0;
  return Object.keys(folderOptions(folders, []))
    .filter((f) => !chosen.includes(f))
    .sort((a, b) => n(b) - n(a) || a.localeCompare(b))
    .map((f) => [f, `${f} · ${reachLabel(n(f))}`]);
}

export function folderOptions(folders: string[], keep: string[]): Record<string, string> {
  const all = [...new Set([...folders, ...keep].map(stripSlashes).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  return Object.fromEntries(all.map((f) => [f, f]));
}

/** Pure: the list with this folder in it, once. */
export function withFolder(list: string[], folder: string): string[] {
  return list.includes(folder) ? list : [...list, folder];
}

/** Pure: the list without this folder. */
export function withoutFolder(list: string[], folder: string): string[] {
  return list.filter((f) => f !== folder);
}

/**
 * Keep the folder dropdowns offering the vault's folders. Obsidian reads
 * getSettingDefinitions() once, when the tab is added — at plugin load, before
 * the vault is indexed — and draws that copy on every open; a display()
 * override is bypassed in 1.13. So the definitions are read again once the
 * vault is indexed, and whenever a folder is made, removed or renamed. A note
 * event costs one type check.
 */
export function keepFoldersFresh(app: App, tab: { update(): void }, register: (ref: EventRef) => void): void {
  app.workspace.onLayoutReady(() => {
    tab.update();
    const refresh = (file: TAbstractFile) => {
      if (file instanceof TFolder) tab.update();
    };
    register(app.vault.on('create', refresh));
    register(app.vault.on('delete', refresh));
    register(app.vault.on('rename', refresh));
  });
}

/** Imported notes become selectable as soon as Obsidian indexes their frontmatter. */
export function keepBanksFresh(app: App, host: SettingsHost, tab: { update(): void }, register: (ref: EventRef) => void): void {
  let known = '';
  const refresh = () => {
    const paths = bankNotes(app, host.settings.bankFolder).map(file => file.path).sort().join('\n');
    if (paths === known) return;
    known = paths;
    tab.update();
  };
  app.workspace.onLayoutReady(refresh);
  register(app.metadataCache.on('changed', file => {
    if (bankKey(file.path, host.settings.bankFolder)) refresh();
  }));
  register(app.vault.on('delete', file => {
    if (file instanceof TFolder || bankKey(file.path, host.settings.bankFolder)) refresh();
  }));
  register(app.vault.on('rename', (file, oldPath) => {
    const { bankFolder, bankWeights } = host.settings;
    const oldKey = bankKey(oldPath, bankFolder);
    const newKey = bankKey(file.path, bankFolder);
    if (!oldKey && !newKey && !(file instanceof TFolder)) return;
    if (oldKey && newKey && (Object.hasOwn(bankWeights, oldKey) || bankNotes(app, bankFolder).some(note => note.path === file.path))) {
      const next = { ...bankWeights, [newKey]: bankWeight(oldKey, bankWeights) };
      delete next[oldKey];
      host.settings.bankWeights = next;
      void host.saveSettings().catch(showSettingsError);
    }
    refresh();
  }));
}

/** Pure: something the endpoint call can actually be made against. */
export function isEndpoint(v: string): boolean {
  try {
    const u = new URL(v.trim());
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}
