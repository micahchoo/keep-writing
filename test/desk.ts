// The plugin as far as asking for questions goes, on a fake vault: real presses, the real Interview, the real model
// client up to the wire. What a person would see is recorded instead of drawn.
import type { TFile } from 'obsidian';
import { Asking } from '../src/asking';
import type { Asked } from '../src/asking';
import { Interview } from '../src/interview';
import KeepWritingPlugin from '../src/main';
import { ChoiceModal } from '../src/modals';
import type { Around, Choice } from '../src/modals';
import { DEFAULT_SETTINGS } from '../src/settings';
import type { FakeVault } from './fake-vault';

export interface Shown {
  titles: string[];
  head: string[];
  foot: string;
  choose(title: string): void;
}

interface Inside {
  app: unknown;
  model: unknown;
  interview: Interview;
  asking: Asking;
  settings: typeof DEFAULT_SETTINGS;
  unloaded: boolean;
  buildModel(): unknown;
  saveSettings(): Promise<void>;
  saveData(): Promise<void>;
  loadData(): Promise<unknown>;
  markUnderCursor(view: unknown, line: number): Promise<void>;
  finishUnderCursor(view: unknown, line: number): Promise<void>;
}

export function desk(v: FakeVault, settings: Partial<typeof DEFAULT_SETTINGS> = {}) {
  const plugin = new (KeepWritingPlugin as unknown as new () => Inside)();
  const said: string[] = [];
  const lists: Shown[] = [];
  const arrived: Asked[] = [];
  const begun: Asked[] = [];
  plugin.app = Object.assign(v.app, { secretStorage: { getSecret: () => '', setSecret: () => {} } });
  plugin.settings = { ...DEFAULT_SETTINGS, enableModel: true, baseUrl: 'http://127.0.0.1:9/v1', model: 'stand-in', ...settings };
  plugin.saveData = async () => {};
  plugin.loadData = async () => null;
  plugin.model = plugin.buildModel();
  const surface = { notices: said, landing: true };
  plugin.interview = new Interview(plugin as never, {
    placeCursor: async (file, find) => surface.landing && find(await v.app.vault.read(file)) !== null,
    notice: (message) => { said.push(message); },
    settle: async () => {},
    leave: async () => {},
  });
  const out = { plugin, asking: null as unknown as Asking, said, lists, arrived, begun, surface, rows: 0, press, settings: change, stop };
  plugin.asking = out.asking = new Asking({
    app: v.app,
    interview: () => plugin.interview,
    modelOn: () => plugin.settings.enableModel,
    say: (message) => { said.push(message); },
    run: (job) => { void job().catch((e: unknown) => { said.push(String(e)); }); },
    into: (job) => { void job().catch((e: unknown) => { said.push(String(e)); }); },
    list: () => { out.rows++; },
    begun: (request) => { begun.push(request); },
    changed: () => {},
    opening: () => {},
    arrived: (request) => { arrived.push(request); },
  });
  (plugin as unknown as { say(m: string): void }).say = (message) => { said.push(message); };
  const before = ChoiceModal.prototype.open;
  ChoiceModal.prototype.open = function (this: ChoiceModal<unknown>) {
    const inside = this as unknown as { choices: Choice<unknown>[]; around: Around };
    lists.push({ titles: inside.choices.map((c) => c.title), head: inside.around.head ?? [], foot: inside.around.foot ?? '', choose: (title) => { const c = inside.choices.find((x) => x.title === title); if (!c) throw new Error(`no row “${title}”`); this.onChooseSuggestion(c); } });
  };
  function press(how: 'mark' | 'finish', file: TFile, document: string, line: number): Promise<void> {
    const view = { file, editor: { getValue: () => document } };
    return how === 'mark' ? plugin.markUnderCursor(view, line) : plugin.finishUnderCursor(view, line);
  }
  async function change(baseUrl: string): Promise<void> {
    plugin.settings.baseUrl = baseUrl;
    await plugin.saveSettings();
  }
  function stop(): void {
    plugin.unloaded = true;
    out.asking.requests.clear();
    ChoiceModal.prototype.open = before;
  }
  return out;
}
