// The `obsidian` package ships types only; give bun a runtime shape for the
// few values modules import at runtime (Notice). Pure functions under test
// never touch it.
import { StateField } from '@codemirror/state';
import { plugin } from 'bun';
import { mock } from 'bun:test';
// The library Obsidian parses properties with, so what is broken there is broken here.
import { parse } from 'yaml';
// Obsidian hands on this very library.
import moment from 'moment';

// The browser timer used to yield large draws; Bun supplies the same timer API.
Object.defineProperty(globalThis, 'window', { value: globalThis, configurable: true });

// `starter/*.md` is the shipped question bank, imported as TEXT: esbuild is
// told so in esbuild.config.mjs, and bun must be told separately, because its
// own `.md` loader renders markdown to HTML. Without this the tests read the
// shipped bank as `<ul><li>…` and every assertion about it is meaningless.
plugin({
  name: 'markdown as text',
  setup(build) {
    build.onLoad({ filter: /\.md$/ }, async (args) => ({
      contents: `export default ${JSON.stringify(await Bun.file(args.path).text())};`,
      loader: 'js',
    }));
  },
});

mock.module('obsidian', () => ({
  moment,
  debounce: (fn: (...a: unknown[]) => void) => fn,
  Notice: class {
    constructor(public message: string) {}
  },
  Modal: class {},
  SuggestModal: class {
    setPlaceholder(): void {}
  },
  FuzzySuggestModal: class {},
  Plugin: class {},
  PluginSettingTab: class {
    display(): void {}
    update(): void {}
  },
  Setting: class {},
  DropdownComponent: class {},
  TextAreaComponent: class {},
  ExtraButtonComponent: class {},
  MarkdownView: class {},
  editorInfoField: StateField.define({ create: () => ({}), update: (v) => v }),
  // Desktop unless a test says otherwise; main.ts reads this to go flat.
  Platform: { isDesktop: true, isMobile: false, isDesktopApp: true, isMobileApp: false, isPhone: false, isTablet: false },
  TFile: class {},
  TFolder: class {},
  setIcon: () => {},
  // The real thing, not a pass-through: a mock that handed the path back
  // unchanged would make every test about path handling a lie. Matches the
  // documented behaviour — collapse `\` and repeated `/` to one `/`, drop
  // leading and trailing slashes, turn non-breaking spaces into spaces, then
  // String.prototype.normalize.
  normalizePath: (path: string) =>
    path.replace(/([\\/])+/g, '/').replace(/(^\/+|\/+$)/g, '').replace(/\u00A0/g, ' ').normalize(),
  // Copied from Obsidian 1.13.3's app.js: what it takes for properties decides what we may write into.
  getFrontMatterInfo: (text: string) => {
    const open = /^---\r?\n/.exec(text);
    const close = open && /\n(---[ \t]*)(\r?\n|$)/.exec(text);
    if (!open || !close) return { exists: false, contentStart: 0, from: 0, to: 0, frontmatter: '' };
    const from = open[0].length;
    const to = close.index + 1;
    return { exists: true, frontmatter: text.slice(from, to), from, to, contentStart: close.index + close[0].length };
  },
  parseYaml: (text: string): unknown => parse(text),
  MarkdownRenderer: { render: async () => {} },
  requestUrl: async () => ({ status: 0, text: '' }),
}));
